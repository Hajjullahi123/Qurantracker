import React, { useEffect, useRef, useState } from 'react';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SECONDS = 300;
const MIME_CHOICES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const pickMime = () => (typeof MediaRecorder === 'undefined' ? null : MIME_CHOICES.find(m => MediaRecorder.isTypeSupported?.(m)) || '');
const extFor = type => (type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm');

// Record a recitation in the browser, or pick an audio file. Calls onChange(File | null).
const AudioCapture = ({ value, onChange }) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const recRef = useRef(null);
  const timerRef = useRef(null);
  const streamRef = useRef(null);
  const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && pickMime() !== null;

  useEffect(() => {
    if (!value) { setPreviewUrl(null); return undefined; }
    const url = URL.createObjectURL(value);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);
  useEffect(() => () => { clearInterval(timerRef.current); streamRef.current?.getTracks().forEach(t => t.stop()); }, []);

  const stop = () => { clearInterval(timerRef.current); if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop(); };

  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 });
      const chunks = [];
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        setRecording(false);
        const type = rec.mimeType || mime || 'audio/webm';
        const blob = new Blob(chunks, { type });
        if (blob.size > MAX_BYTES) { setError('That recording is too long. Keep it under 5 minutes.'); return; }
        if (blob.size) onChange(new File([blob], `recitation.${extFor(type)}`, { type: type.split(';')[0] }));
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds(s => { if (s + 1 >= MAX_SECONDS) stop(); return s + 1; }), 1000);
    } catch {
      setError('The microphone could not be used. Allow microphone access, or choose a file instead.');
    }
  };

  const pick = e => {
    const f = e.target.files?.[0];
    setError('');
    if (!f) return;
    if (!f.type.startsWith('audio/')) { setError('Choose an audio file.'); return; }
    if (f.size > MAX_BYTES) { setError('That file is larger than 5 MB.'); return; }
    onChange(f);
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0'), ss = String(seconds % 60).padStart(2, '0');
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {canRecord && !recording && <button type="button" onClick={start} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-black uppercase tracking-widest hover:bg-rose-700">● Record</button>}
        {recording && <button type="button" onClick={stop} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black uppercase tracking-widest">■ Stop {mm}:{ss}</button>}
        {!recording && (
          <label className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-black uppercase tracking-widest cursor-pointer hover:border-slate-300">
            Choose file
            <input type="file" accept="audio/*" onChange={pick} className="hidden" />
          </label>
        )}
        {value && !recording && <button type="button" onClick={() => onChange(null)} className="text-xs font-bold text-rose-600 hover:underline">Remove</button>}
      </div>
      {previewUrl && <audio controls src={previewUrl} className="w-full h-9" />}
      {error && <div className="text-xs font-bold text-rose-600 max-w-none text-left">{error}</div>}
      <div className="text-[10px] text-slate-400 max-w-none text-left">Up to 5 minutes or 5 MB. Parents and the student can play it back.</div>
    </div>
  );
};

export default AudioCapture;
