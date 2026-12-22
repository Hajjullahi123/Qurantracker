import React, { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../../api';
import { toast } from '../../utils/toast';
import useSchoolSettings from '../../hooks/useSchoolSettings';

// A card still held in front of the camera is not sent again for this long
const CAMERA_REPEAT_MS = 20000;
// Two identical keyboard / reader entries closer together than this are one scan (reader double-fires)
const KEYBOARD_REPEAT_MS = 1500;

const ArrivalScanner = () => {
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [pending, setPending] = useState(0); // scans waiting or being processed
  const [lastScan, setLastScan] = useState(null);
  const [scanHistory, setScanHistory] = useState([]);
  const [dailyStats, setDailyStats] = useState([]);
  const [statsState, setStatsState] = useState('loading'); // loading | ok | error
  const [expandedDays, setExpandedDays] = useState([0]);

  // Camera mode state
  const [cameraMode, setCameraMode] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [scanFlash, setScanFlash] = useState(false); // green flash on success

  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const animFrameRef = useRef(null);
  const runIdRef = useRef(0);          // each camera start gets a number; an older loop stops itself
  const lastTickRef = useRef(0);
  const jsQRRef = useRef(null);
  const queueRef = useRef([]);         // scans waiting to be sent, in order
  const workingRef = useRef(false);
  const recentRef = useRef(new Map()); // id -> time it was last accepted
  const processRef = useRef(null);     // always the newest processScan, so the queue never uses stale state
  const audioCtxRef = useRef(null);
  const loading = pending > 0;

  const { settings: schoolSettings } = useSchoolSettings();

  useEffect(() => {
    fetchStats();
    return () => {
      try { audioCtxRef.current && audioCtxRef.current.close(); } catch { /* ignore */ }
    };
  }, []);

  // Keep barcode-scanner input focused when NOT in camera mode
  useEffect(() => {
    if (cameraMode) return;
    const focusInterval = setInterval(() => {
      if (document.activeElement !== inputRef.current) {
        inputRef.current?.focus();
      }
    }, 1000);
    return () => clearInterval(focusInterval);
  }, [cameraMode]);

  // Start / stop camera when mode toggles
  useEffect(() => {
    if (cameraMode) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [cameraMode]);

  // Short tones made on the device. Nothing is downloaded, so the confirmation is instant and works offline.
  const beep = (kind) => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = audioCtxRef.current || (audioCtxRef.current = new Ctx());
      if (ctx.state === 'suspended') ctx.resume();
      const tones = kind === 'ok' ? [[880, 0.12]] : kind === 'info' ? [[520, 0.1]] : [[220, 0.16], [170, 0.22]];
      let t = ctx.currentTime;
      tones.forEach(([freq, len]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.18, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + len);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + len);
        t += len + 0.04;
      });
    } catch { /* sound is a bonus, never a reason to fail a scan */ }
  };

  const cameraMessage = (err) => {
    if (!window.isSecureContext) return 'The camera only works on a secure (https) page.';
    switch (err && err.name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return 'Camera access was blocked. Allow the camera for this site in the browser settings and try again.';
      case 'NotFoundError':
      case 'OverconstrainedError':
        return 'No camera was found on this device.';
      case 'NotReadableError':
        return 'The camera is being used by another app. Close it and try again.';
      default:
        return 'The camera could not be started. Please try again.';
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setCameraReady(false);
    const runId = ++runIdRef.current;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw Object.assign(new Error('no camera api'), { name: 'SecurityError' });
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      // The page may have left camera mode while the permission prompt was open
      if (runId !== runIdRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      streamRef.current = stream;
      if (!jsQRRef.current) jsQRRef.current = (await import('jsqr')).default;
      if (runId !== runIdRef.current) return;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.onloadedmetadata = () => {
          if (runId !== runIdRef.current) return;
          setCameraReady(true);
          scanLoop(runId);
        };
        video.play().catch(() => { /* autoplay is allowed for a muted, inline video; ignore */ });
      }
    } catch (err) {
      if (runId !== runIdRef.current) return;
      setCameraError(cameraMessage(err));
      console.error('Camera error:', err);
    }
  };

  const stopCamera = () => {
    runIdRef.current += 1; // any loop that is still running sees a new number and ends
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    animFrameRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  };

  // About ten looks per second; paused while the tab is hidden. Hands each code to the queue and keeps looking.
  const scanLoop = (runId) => {
    const step = (ts) => {
      if (runId !== runIdRef.current) return;
      animFrameRef.current = requestAnimationFrame(step);
      if (document.hidden || ts - lastTickRef.current < 100) return;
      lastTickRef.current = ts;

      const video = videoRef.current;
      const canvas = canvasRef.current;
      const jsQR = jsQRRef.current;
      if (!video || !canvas || !jsQR || video.readyState !== video.HAVE_ENOUGH_DATA) return;

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // Both dark-on-light and light-on-dark codes are read
      const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
      if (code && code.data) enqueueScan(code.data, 'camera');
    };
    animFrameRef.current = requestAnimationFrame(step);
  };

  const fetchStats = async () => {
    try {
      const response = await api.get('/api/attendance/arrival-stats');
      if (response.ok) {
        const data = await response.json();
        setDailyStats(data);
        setStatsState('ok');
      } else {
        setStatsState('error');
      }
    } catch (error) {
      console.error('Error fetching arrival stats:', error);
      setStatsState('error');
    }
  };

  // Every scan goes into a queue and is sent in order, so a card scanned while the previous one is still being
  // processed is never lost. The input box stays usable all the time.
  const runQueue = async () => {
    if (workingRef.current) return;
    workingRef.current = true;
    try {
      while (queueRef.current.length > 0) {
        const item = queueRef.current.shift();
        await processRef.current(item.id, item.source);
        setPending(queueRef.current.length);
      }
    } finally {
      workingRef.current = false;
      setPending(queueRef.current.length);
    }
  };

  const enqueueScan = (raw, source) => {
    const id = String(raw || '').trim();
    if (!id) return;
    const key = id.toLowerCase();
    const now = Date.now();
    const repeatMs = source === 'camera' ? CAMERA_REPEAT_MS : KEYBOARD_REPEAT_MS;
    const last = recentRef.current.get(key);
    if (last && now - last < repeatMs) return; // same card still in view, or a reader that fired twice
    recentRef.current.set(key, now);
    queueRef.current.push({ id, source });
    setPending(queueRef.current.length + (workingRef.current ? 1 : 0));
    runQueue();
  };

  const processScan = async (id, source) => {
    try {
      const response = await api.post('/api/attendance/scan', { admissionNumber: id, source });
      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        const scanResult = {
          student: data.student,
          staff: data.staff,
          isStaff: data.isStaff,
          time: new Date().toLocaleTimeString(),
          success: true
        };
        setLastScan(scanResult);
        const historyItem = data.isStaff
          ? { name: data.staff.name, time: scanResult.time, isStaff: true }
          : { name: data.student.name, time: scanResult.time, isStaff: false };
        setScanHistory(prev => [historyItem, ...prev].slice(0, 10));

        // Flash green on camera mode
        setScanFlash(true);
        setTimeout(() => setScanFlash(false), 600);

        if (data.isStaff) {
          toast.success(`Welcome ${data.staff.name} (Staff)!`);
        } else {
          toast.success(`Welcome ${data.student.name}! Notification sent to parent.`);
        }

        // A QR without the security code is an old card: it still works, but it should be reprinted
        if (data.unsignedCard) toast.info('Old card without a security code. Please reprint it.');

        fetchStats();
        beep('ok');
      } else if (data.alreadyScanned) {
        // Not a fault: the person is simply already in
        toast.info(`${data.message}${data.arrivedAt ? ` (${data.arrivedAt})` : ''}`);
        beep('info');
      } else {
        toast.error(data.message || data.error || 'Scan failed');
        beep('error');
        // A failed scan may be tried again straight away
        recentRef.current.delete(String(id).toLowerCase());
      }
    } catch (error) {
      toast.error('Could not reach the server. Check the connection and scan again.');
      beep('error');
      recentRef.current.delete(String(id).toLowerCase());
    } finally {
      if (!cameraMode) inputRef.current?.focus();
    }
  };
  processRef.current = processScan;

  const handleScan = (e) => {
    e.preventDefault();
    const value = admissionNumber;
    setAdmissionNumber('');
    enqueueScan(value, 'keyboard');
  };

  const toggleCameraMode = () => {
    setCameraMode(prev => !prev);
    recentRef.current.clear();
  };

  const toggleDay = (idx) => {
    setExpandedDays(prev =>
      prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx]
    );
  };

  return (
    <div className="p-6 max-w-4xl mx-auto min-h-screen bg-gray-50">
      <div className="bg-white rounded-2xl shadow-xl overflow-hidden border border-gray-100">
        <div className="bg-primary p-8 text-white text-center">
          <h1 className="text-3xl font-bold mb-2">Gate Scanning System</h1>
          <div className="flex justify-center gap-4 mt-2">
            <p className="opacity-90">Safe Arrival Notifications • {schoolSettings?.schoolName || 'Hirzul Amani'}</p>
            {dailyStats && dailyStats.length > 0 && dailyStats[0]?.staffStats && (
              <span className="bg-white/20 px-3 py-1 rounded-full text-xs font-bold backdrop-blur-sm">
                Today: {(dailyStats[0].staffStats?.scanned || 0) + (dailyStats[0].studentStats?.reduce((acc, curr) => acc + (curr.scanned || 0), 0) || 0)} Arrivals
              </span>
            )}
          </div>
        </div>

        <div className="p-8">
          <div className="mb-12 text-center">
            {/* Mode Toggle */}
            <div className="flex justify-center mb-6">
              <div className="inline-flex items-center bg-gray-100 rounded-xl p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setCameraMode(false)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-all ${!cameraMode ? 'bg-white text-primary shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h.01M16 12h.01M12 12h.01M16 12h.01M8 12h.01M8 16h.01M16 16h.01" />
                  </svg>
                  Barcode Scanner
                </button>
                <button
                  type="button"
                  onClick={toggleCameraMode}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-all ${cameraMode ? 'bg-white text-primary shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  Camera QR Scan
                </button>
              </div>
            </div>

            {/* BARCODE SCANNER MODE */}
            {!cameraMode && (
              <>
                <div className="flex justify-center mb-6">
                  <div className="w-24 h-24 bg-primary/10 rounded-full flex items-center justify-center">
                    <svg className="w-12 h-12 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h.01M16 12h.01M12 12h.01M16 12h.01M8 12h.01M8 16h.01M16 16h.01" />
                    </svg>
                  </div>
                </div>
                <h2 className="text-xl font-semibold text-gray-800 mb-4">Ready to Scan ID Card</h2>
                <form onSubmit={handleScan} className="max-w-md mx-auto relative">
                  <input
                    ref={inputRef}
                    type="text"
                    value={admissionNumber}
                    onChange={(e) => setAdmissionNumber(e.target.value)}
                    autoFocus
                    placeholder="Scan Card or Type ID"
                    className={`w-full px-6 py-4 text-center text-2xl font-mono tracking-widest border-2 border-gray-200 rounded-xl focus:border-primary focus:ring-4 focus:ring-primary/20 transition-all outline-none uppercase ${dailyStats[0]?.isHoliday ? 'bg-gray-100 cursor-not-allowed opacity-50' : ''}`}
                    disabled={dailyStats[0]?.isHoliday}
                  />
                  {loading && (
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
                      {pending > 1 && <span className="text-xs font-bold text-primary">{pending} waiting</span>}
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                    </div>
                  )}
                </form>
                {dailyStats[0]?.isHoliday && (
                  <div className="mt-4 inline-flex items-center gap-2 bg-blue-50 text-blue-700 px-4 py-2 rounded-lg text-sm font-bold border border-blue-100 animate-pulse">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    TODAY IS A {dailyStats[0].holidayName?.toUpperCase() || 'HOLIDAY'} - SCHOOL CLOSED
                  </div>
                )}
                <p className="text-sm text-gray-500 mt-4 italic font-medium">Auto-focus enabled for barcode scanners.</p>
              </>
            )}

            {/* CAMERA QR MODE */}
            {cameraMode && (
              <div className="max-w-lg mx-auto">
                {cameraError ? (
                  <div className="bg-red-50 border border-red-200 rounded-2xl p-8 text-center">
                    <svg className="w-12 h-12 text-red-400 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.834-1.962-.834-2.732 0L3.07 16.5C2.3 17.333 3.262 19 4.8 19z" />
                    </svg>
                    <p className="text-red-700 font-bold text-sm">{cameraError}</p>
                    <button
                      onClick={startCamera}
                      className="mt-4 px-6 py-2 bg-red-600 text-white rounded-xl text-sm font-bold hover:bg-red-700 transition-colors"
                    >
                      Try Again
                    </button>
                  </div>
                ) : (
                  <div className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-primary/20 bg-black">
                    {/* Live video */}
                    <video
                      ref={videoRef}
                      className="w-full max-h-80 object-cover"
                      playsInline
                      muted
                    />
                    {/* Hidden canvas for QR decoding */}
                    <canvas ref={canvasRef} className="hidden" />

                    {/* Scan frame overlay */}
                    {cameraReady && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        {/* Green flash on success */}
                        {scanFlash && (
                          <div className="absolute inset-0 bg-green-400/40 animate-pulse z-20 rounded-xl" />
                        )}
                        {/* Animated scanning frame */}
                        <div className={`relative w-48 h-48 transition-colors duration-300 ${scanFlash ? 'border-green-400' : 'border-white'}`}>
                          {/* Corner brackets */}
                          <div className={`absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 rounded-tl-lg transition-colors ${scanFlash ? 'border-green-400' : 'border-white'}`} />
                          <div className={`absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 rounded-tr-lg transition-colors ${scanFlash ? 'border-green-400' : 'border-white'}`} />
                          <div className={`absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 rounded-bl-lg transition-colors ${scanFlash ? 'border-green-400' : 'border-white'}`} />
                          <div className={`absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 rounded-br-lg transition-colors ${scanFlash ? 'border-green-400' : 'border-white'}`} />
                          {/* Scanning line */}
                          {!scanFlash && (
                            <div className="absolute left-2 right-2 h-0.5 bg-primary/80 animate-scan-line" />
                          )}
                        </div>
                      </div>
                    )}

                    {/* Loading overlay */}
                    {!cameraReady && !cameraError && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70">
                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-white mb-3" />
                        <p className="text-white text-sm font-medium">Starting camera...</p>
                      </div>
                    )}

                    {/* Processing badge: the camera keeps looking while a scan is sent */}
                    {loading && (
                      <div className="absolute top-3 right-3 z-30 flex items-center gap-2 bg-black/60 text-white text-xs font-bold px-3 py-1.5 rounded-full">
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                        {pending > 1 ? `${pending} waiting` : 'Processing...'}
                      </div>
                    )}
                  </div>
                )}

                {!cameraError && (
                  <p className="text-sm text-gray-500 mt-4 font-medium">
                    📷 Point the camera at a student or staff QR code. It scans automatically.
                  </p>
                )}

                {/* Also allow manual entry in camera mode */}
                <form onSubmit={handleScan} className="flex gap-2 mt-4">
                  <input
                    type="text"
                    value={admissionNumber}
                    onChange={(e) => setAdmissionNumber(e.target.value)}
                    placeholder="Or type admission number manually"
                    className="flex-1 px-4 py-2.5 border-2 border-gray-200 rounded-xl text-sm font-mono focus:border-primary outline-none uppercase"
                  />
                  <button
                    type="submit"
                    disabled={!admissionNumber.trim()}
                    className="px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary/90 transition-colors disabled:opacity-50"
                  >
                    Submit
                  </button>
                </form>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Last Scan Detail */}
            <div className="bg-gray-50 rounded-xl p-6 border border-gray-200 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 right-0 p-2">
                {lastScan && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${lastScan.isStaff ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                    {lastScan.isStaff ? 'STAFF' : 'STUDENT'}
                  </span>
                )}
              </div>
              <h3 className="text-sm font-black text-gray-400 uppercase tracking-widest mb-4">Last Scanned</h3>
              {lastScan ? (
                <div className="flex items-center gap-4 animate-fadeIn">
                  <div className={`w-16 h-16 rounded-full flex items-center justify-center ${lastScan.isStaff ? 'bg-purple-100' : 'bg-green-100'}`}>
                    <svg className={`w-8 h-8 ${lastScan.isStaff ? 'text-purple-600' : 'text-green-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div>
                    <h4 className="text-xl font-bold text-gray-800 leading-tight">{lastScan.isStaff ? lastScan.staff.name : lastScan.student.name}</h4>
                    <p className="text-sm text-gray-600 font-medium">
                      {lastScan.isStaff ? lastScan.staff.role : `Class: ${lastScan.student.class}`}
                    </p>
                    <p className="text-xs text-primary font-black mt-1 flex items-center gap-1 uppercase">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                      ARRIVED AT {lastScan.time}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-gray-400 italic">
                  <p>Awaiting cards...</p>
                </div>
              )}
            </div>

            {/* Scan History */}
            <div className="bg-gray-50 rounded-xl p-6 border border-gray-200 shadow-sm">
              <h3 className="text-sm font-black text-gray-400 uppercase tracking-widest mb-4">Recent Scans</h3>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                {scanHistory.map((scan, i) => (
                  <div key={i} className="flex justify-between items-center text-sm p-3 bg-white rounded-lg border border-gray-100 shadow-sm hover:border-primary/30 transition-colors">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${scan.isStaff ? 'bg-purple-500' : 'bg-green-500'}`}></span>
                      <span className="font-bold text-gray-700">{scan.name}</span>
                      {scan.isStaff && <span className="text-[9px] bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded font-black">STAFF</span>}
                    </div>
                    <span className="text-gray-400 font-mono text-xs bg-gray-50 px-2 py-1 rounded">{scan.time}</span>
                  </div>
                ))}
                {scanHistory.length === 0 && <p className="text-center text-gray-400 py-8 italic font-medium">No history yet</p>}
              </div>
            </div>
          </div>

          <div className="mt-12 space-y-12">
            {Array.isArray(dailyStats) && dailyStats.map((day, dayIdx) => (
              <div key={dayIdx} className="animate-fadeIn">
                <div
                  onClick={() => toggleDay(dayIdx)}
                  className="flex items-center justify-between mb-6 bg-gray-50/50 p-4 rounded-xl cursor-pointer hover:bg-gray-100 transition-all border border-transparent hover:border-gray-200 group"
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg transition-colors ${expandedDays.includes(dayIdx) ? 'bg-primary text-white' : 'bg-gray-200 text-gray-500'}`}>
                      <svg className={`w-5 h-5 transition-transform duration-300 ${expandedDays.includes(dayIdx) ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-gray-800 uppercase tracking-tighter">
                        {day.date ? new Date(day.date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }) : 'Unknown Date'}
                      </h3>
                      <div className="flex items-center gap-2 mt-0.5">
                        {dayIdx === 0 && (
                          <span className="bg-primary text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse">LIVE</span>
                        )}
                        <span className="text-[10px] font-bold text-gray-400">
                          {day.staffStats?.scanned || 0} Staff • {day.studentStats?.reduce((acc, curr) => acc + (curr.scanned || 0), 0) || 0} Students
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="hidden md:block text-right">
                      <p className="text-[10px] text-gray-400 font-black uppercase mb-0.5">Quick Stat</p>
                      <p className="text-sm font-bold text-primary">
                        {day.isHoliday ? 'SCHOOL CLOSED' : `${Math.round(((day.staffStats?.scanned || 0) + (day.studentStats?.reduce((acc, curr) => acc + (curr.scanned || 0), 0) || 0)) /
                          Math.max(1, (day.staffStats?.total || 0) + (day.studentStats?.reduce((acc, curr) => acc + (curr.total || 0), 0) || 0)) * 100)}% Arrival`}
                      </p>
                    </div>
                  </div>
                </div>

                {day.isHoliday && (
                  <div className="bg-blue-50 border border-blue-100 rounded-2xl p-6 mb-12 text-center animate-fadeIn">
                    <h4 className="text-lg font-black text-blue-900 uppercase mb-1">NO SCANNING EXPECTED: {day.holidayName || 'Holiday'}</h4>
                    <p className="text-blue-600 font-medium">All students and staff were officially excused for this day.</p>
                  </div>
                )}

                {expandedDays.includes(dayIdx) && !day.isHoliday && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-fadeIn">
                    {/* Overall Staff Card */}
                    <div className="bg-purple-50 border-2 border-purple-100 rounded-2xl p-6 shadow-sm">
                      <div className="flex justify-between items-start mb-4">
                        <div className="bg-purple-600 text-white p-2 rounded-lg">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
                        </div>
                        <span className="text-xs font-black text-purple-700 uppercase">TEACHERS & STAFF</span>
                      </div>
                      <div className="space-y-4">
                        <div>
                          <div className="flex justify-between text-sm font-bold text-purple-800 mb-1">
                            <span>Scanned</span>
                            <span>{day.staffStats?.scanned || 0}</span>
                          </div>
                          <div className="w-full bg-purple-200 rounded-full h-2">
                            <div
                              className="bg-purple-600 h-2 rounded-full transition-all duration-1000"
                              style={{ width: `${((day.staffStats?.scanned || 0) / Math.max(1, day.staffStats?.total || 0)) * 100}%` }}
                            ></div>
                          </div>
                        </div>
                        <div className="flex justify-between items-center bg-white/50 p-2 rounded-lg border border-purple-100">
                          <span className="text-xs font-bold text-gray-500 uppercase">Absent (Unscanned)</span>
                          <span className="text-sm font-black text-red-500">{day.staffStats?.unscanned || 0}</span>
                        </div>
                      </div>
                    </div>

                    {/* Individual Class Summary Cards */}
                    {day.studentStats?.map((cls, idx) => (
                      <div key={idx} className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex justify-between items-start mb-3">
                          <h4 className="text-sm font-black text-gray-800 uppercase truncate pr-4">{cls.className}</h4>
                          <span className="bg-gray-100 text-gray-600 text-[10px] font-black px-2 py-0.5 rounded-full">STUDENTS</span>
                        </div>
                        <div className="grid grid-cols-2 gap-4 mb-3">
                          <div className="bg-green-50 rounded-xl p-3 text-center border border-green-100">
                            <p className="text-[10px] font-black text-green-700 uppercase mb-1">Scanned</p>
                            <p className="text-xl font-black text-green-800">{cls.scanned}</p>
                          </div>
                          <div className="bg-orange-50 rounded-xl p-3 text-center border border-orange-100">
                            <p className="text-[10px] font-black text-orange-700 uppercase mb-1">Absent</p>
                            <p className="text-xl font-black text-orange-800">{cls.unscanned}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-grow bg-gray-100 rounded-full h-1.5 overflow-hidden">
                            <div
                              className="bg-primary h-1.5 rounded-full transition-all duration-1000"
                              style={{ width: `${(cls.scanned / Math.max(1, cls.total)) * 100}%` }}
                            ></div>
                          </div>
                          <span className="text-[10px] font-black text-gray-400 whitespace-nowrap">{cls.scanned}/{cls.total} Total</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {dailyStats.length === 0 && (
              <div className="py-12 text-center text-gray-400 italic font-medium">
                {statsState === 'error' ? 'Arrival statistics are not available right now. Scanning still works.' : statsState === 'ok' ? 'No arrival statistics to show yet.' : 'Loading statistics...'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-8 text-center text-gray-400 text-sm">
        <p>&copy; {new Date().getFullYear()} Premium Gate Security System • Built for Excellence</p>
      </div>

      {/* Scanning line keyframe animation */}
      <style>{`
        @keyframes scan-line {
          0% { top: 8px; }
          50% { top: calc(100% - 8px); }
          100% { top: 8px; }
        }
        .animate-scan-line {
          animation: scan-line 2s ease-in-out infinite;
          position: absolute;
        }
      `}</style>
    </div>
  );
};

export default ArrivalScanner;
