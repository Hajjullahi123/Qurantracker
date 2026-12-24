import React, { useState, useEffect } from 'react';
import { BRAND } from '../brand';
import { useNavigate, useLocation, Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import useSchoolSettings from '../hooks/useSchoolSettings';
import Mark from '../components/shell/Mark'
import ContactFab, { CONTACT } from '../components/shell/ContactFab'
import { FaWhatsapp } from 'react-icons/fa';
import PWAInstallButton from '../components/PWAInstallButton';
import SchoolShowcase from '../components/SchoolShowcase';
import LoginAdvertSection from '../components/LoginAdvertSection';
import { apiCall } from '../api';
import { API_BASE_URL } from '../config';
import { FiFacebook, FiInstagram, FiMessageCircle, FiGlobe, FiMail } from 'react-icons/fi';
import { t as tr } from '../i18n';
import LanguageToggle from '../components/LanguageToggle';

// On the shared platform address the app remembers the last school used on this phone.
const PLATFORM_HOSTS = [...BRAND.platformHosts, 'localhost', '127.0.0.1'];

const Login = () => {
  const { settings: schoolSettings } = useSchoolSettings();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { schoolSlug: urlSlug } = useParams();
  const [schoolSlug, setSchoolSlug] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [slowLoading, setSlowLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetSending, setResetSending] = useState(false);
  const [resetError, setResetError] = useState('');
  const [globalSettings, setGlobalSettings] = useState(null);

  const [step, setStep] = useState(1); // 1: Identifier, 2: School Selection, 3: Password
  const [matchedSchools, setMatchedSchools] = useState([]);
  const [selectedSchool, setSelectedSchool] = useState(null);
  const [serverWarm, setServerWarm] = useState(false);
  const [warmingUp, setWarmingUp] = useState(false);

  useEffect(() => {
    fetchGlobalSettings();
    // 1. Check if schoolSlug is in the URL
    if (urlSlug) {
      setSchoolSlug(urlSlug);
      // Removed setStep(3) - We need to collect the username first!
      localStorage.setItem('schoolSlug', urlSlug);
    } else {
      // 2. Otherwise check if schoolSlug already exists in localStorage
      const savedSlug = localStorage.getItem('schoolSlug');
      if (savedSlug && savedSlug !== 'undefined' && savedSlug !== 'null') {
        setSchoolSlug(savedSlug);
      }
    }
  }, [urlSlug]);

  // PRE-WARM: Fire /ping in the background as soon as the login page loads.
  // This is PURELY informational — it never blocks the user from logging in.
  useEffect(() => {
    const prewarm = async () => {
      setWarmingUp(true);
      try {
        const controller = new AbortController();
        // 15s max — if server doesn't respond, user can still attempt login
        const timeout = setTimeout(() => controller.abort(), 15000);
        await fetch(`${API_BASE_URL.replace(/\/$/, '')}/ping`, {
          method: 'GET',
          signal: controller.signal,
          cache: 'no-store'
        });
        clearTimeout(timeout);
        setServerWarm(true);
      } catch (e) {
        // Even on failure/timeout, allow login to proceed normally
        setServerWarm(false);
      } finally {
        setWarmingUp(false);
      }
    };
    prewarm();
  }, []);

  // Sync selectedSchool with schoolSettings when branding is loaded from URL slug
  useEffect(() => {
    if (urlSlug && schoolSettings?.schoolId && !selectedSchool) {
      setSelectedSchool({
        id: schoolSettings.schoolId,
        name: schoolSettings.name,
        slug: urlSlug,
        logoUrl: schoolSettings.logoUrl
      });
    }
  }, [urlSlug, schoolSettings, selectedSchool]);

  const fetchGlobalSettings = async () => {
    try {
      const res = await apiCall('/api/public/global-settings');
      setGlobalSettings(res.data);
    } catch (error) {
      console.error('Failed to fetch global settings:', error);
    }
  };

  const { login, demoLogin, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Redirect if already logged in
  useEffect(() => {
    if (user) {
      const redirectPath = user.role === 'superadmin' ? '/dashboard' : '/school-home';
      navigate(redirectPath, { replace: true });
    }
  }, [user, navigate]);

  const getLogoUrl = (src) => {
    if (!src) return null;
    if (src.startsWith('data:image') || src.startsWith('http')) return src; // Return base64 or absolute as-is
    const baseUrl = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
    const path = src.startsWith('/') ? src : '/' + src;
    return `${baseUrl}${path}`;
  };

  const handleIdentify = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    setSlowLoading(false);
    
    // Show slow-loading message after 5s (shorter since server should be pre-warmed)
    const slowTimer = setTimeout(() => {
      setSlowLoading(true);
    }, 5000);

    try {
      let res;
      try {
        res = await apiCall('/api/auth/identify', {
          method: 'POST',
          body: JSON.stringify({ 
            identifier: username,
            schoolSlug: urlSlug || schoolSlug 
          })
        });
      } catch (firstErr) {
        // SMART RETRY: If identity fails AND we were using a persisted schoolSlug (but NOT a URL slug),
        // try searching globally. This fixes the "stale logout" issue where a user is stuck 
        // in the previous school's context.
        if (firstErr.response?.status === 404 && schoolSlug && !urlSlug) {
          console.log('[LOGIN] Retrying global identification (stale schoolSlug detected)');
          res = await apiCall('/api/auth/identify', {
            method: 'POST',
            body: JSON.stringify({ identifier: username }) // No schoolSlug filter
          });
        } else {
          throw firstErr;
        }
      }

      clearTimeout(slowTimer);
      setSlowLoading(false);

      if (res.data.globalAccess) {
        // Superadmin with global access - skip school selection and go directly to password
        setSchoolSlug(null); // No school needed
        setStep(3);
      } else if (res.data.schools && res.data.schools.length > 0) {
        setMatchedSchools(res.data.schools);
        if (res.data.schools.length === 1) {
          const school = res.data.schools[0];
          setSelectedSchool(school);
          setSchoolSlug(school.slug);
          localStorage.setItem('schoolSlug', school.slug);
          setStep(3);
        } else {
          setStep(2);
        }
      }
    } catch (err) {
      if (!err.response || err.name === 'TypeError' || (err.message && err.message.toLowerCase().includes('fetch'))) {
        setError('Unable to connect to the authentication server. Please check your network connection.');
      } else {
        setError(err.response?.data?.error || 'Account not found. Please check your username/email.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSchoolSelect = (school) => {
    setSelectedSchool(school);
    setSchoolSlug(school.slug);
    localStorage.setItem('schoolSlug', school.slug);
    setStep(3);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    setSlowLoading(false);

    const loginSlowTimer = setTimeout(() => {
      setSlowLoading(true);
    }, 5000);

    try {
      const result = await login(username, password, schoolSlug);

      clearTimeout(loginSlowTimer);
      setSlowLoading(false);

      if (result.success) {
        // Ensure slug is set in localStorage on successful login
        if (schoolSlug) localStorage.setItem('schoolSlug', schoolSlug);
        const redirectPath = result.role === 'superadmin' ? '/dashboard' : '/school-home';
        navigate(redirectPath, { replace: true });
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError('An unexpected error occurred');
    } finally {
      setLoading(false);
    }
  };

  // Ask the school office to reset this person's password (no email needed)
  const requestPasswordReset = async () => {
    setResetError('');
    setResetSending(true);
    try {
      await apiCall('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: username, schoolSlug: schoolSlug || urlSlug })
      });
      setResetSent(true);
    } catch (err) {
      setResetError(
        err.response?.status === 429
          ? 'Too many requests. Please try again later or ask the school office.'
          : 'Could not send the request. Please try again or ask the school office.'
      );
    } finally {
      setResetSending(false);
    }
  };

  // Forget the school remembered on this phone and start again with the neutral sign-in page
  const switchSchool = () => {
    localStorage.removeItem('schoolSlug');
    window.location.assign('/login');
  };

  const resetFlow = () => {
    // "Change" must also forget a school that was only remembered, not one chosen by the page address
    if (!urlSlug) {
      localStorage.removeItem('schoolSlug');
      setSchoolSlug('');
    }
    setStep(1);
    setPassword('');
    setResetSent(false);
    setResetError('');
    setSelectedSchool(null);
    setMatchedSchools([]);
  };

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <div className="absolute top-3 end-3 z-50"><LanguageToggle /></div>
      <div className="flex-1 flex flex-col md:flex-row overflow-x-clip relative">
      {/* Left side: the cover. Lapis ink, a gold rule, and what the app is for. */}
      <div className="hidden md:flex md:w-1/2 lg:w-3/5 relative flex-col justify-between p-10 lg:p-16 text-white overflow-hidden bg-lapis-800 border-r-[3px] border-gold-400"
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'%3E%3Cg fill='none' stroke='%23ffffff' stroke-opacity='.06' stroke-width='1.2'%3E%3Crect x='14' y='14' width='36' height='36'/%3E%3Crect x='14' y='14' width='36' height='36' transform='rotate(45 32 32)'/%3E%3C/g%3E%3C/svg%3E\")" }}>
        <div className="relative z-10">
          <div className="flex items-center gap-4 mb-14">
            {schoolSettings?.schoolId !== 'global-superadmin' && schoolSettings?.logoUrl
              ? <img src={schoolSettings.logoUrl} alt={`${schoolSettings.schoolName} logo`} className="w-14 h-14 object-contain bg-white p-1" />
              : <Mark size={56} />}
            <div>
              <h1 className="m-0 text-left font-heading text-2xl lg:text-3xl text-white font-medium leading-tight" style={{ color: '#ffffff' }}>
                {schoolSettings?.schoolId !== 'global-superadmin' && schoolSettings?.schoolName ? schoolSettings.schoolName : tr("Hirzul Amani")}
              </h1>
              {schoolSettings?.schoolId !== 'global-superadmin' && schoolSettings?.schoolName && <p className="max-w-none text-left m-0 text-[10.5px] font-bold tracking-[.24em] uppercase text-gold-400">{tr("Hirzul Amani")}</p>}
            </div>
          </div>

          <div className="max-w-xl">
            <h2 className="font-heading font-medium text-5xl lg:text-6xl xl:text-7xl leading-[1.05] tracking-tight text-white mb-8">{tr("Memorise.")}<br />
              <span className="text-gold-400 italic">{tr("Revise.")}</span><br />{tr("Recite.")}</h2>
            <p className="text-lapis-200 text-lg mb-12 leading-relaxed max-w-lg text-left">{tr("Follow every lesson, every revision and every recitation, from the first ayah to the last, for each student, class and school.")}</p>

            <ol className="list-none p-0 m-0 max-w-lg border-t border-lapis-600">
              {[
                ['Sabaq', 'The new lesson, recorded in a minute for the whole class.'],
                ['Sabqi', 'Recent revision, so last week stays solid.'],
                ['Manzil', 'Long-term revision. Every juz that is due is flagged.']
              ].map(([t, d]) => (
                <li key={t} className="grid grid-cols-[92px_1fr] gap-4 py-4 border-b border-lapis-600 text-left">
                  <span className="font-heading text-2xl text-gold-400 leading-none">{t}</span>
                  <span className="text-lapis-100 text-[15px] leading-snug">{d}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Help card: shown only when the platform owner has set a contact link in the platform settings */}
        {globalSettings?.whatsappUrl && (
          <div className="relative z-10 border border-lapis-600 p-6 mt-auto">
            <p className="text-white text-lg font-bold mb-2">{tr("Need help?")}</p>
            <p className="text-lapis-200 text-sm mb-4 text-left max-w-none">{tr("Questions about setting up your school or signing in? Send us a message.")}</p>
            <a
              href={globalSettings.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-[#25D366] text-white px-6 py-2.5 rounded-full font-bold text-sm transform transition-all hover:scale-105 active:scale-95 shadow-lg"
            >
              <FiMessageCircle className="w-5 h-5" />{tr("Message us on WhatsApp")}</a>
          </div>
        )}
      </div>

      {/* Right Side: Login Form */}
      <div id="login-section" className="md:w-1/2 lg:w-2/5 flex flex-col bg-paper relative md:sticky md:top-0 md:h-screen md:overflow-y-auto md:self-start">
        {/* Phone header */}
        <div className="md:hidden relative overflow-hidden text-white px-6 pt-6 pb-14 bg-lapis-800 border-b-[3px] border-gold-400">
          <div className="relative flex items-center gap-3">
            {schoolSettings?.schoolId !== 'global-superadmin' && schoolSettings?.logoUrl
              ? <img src={schoolSettings.logoUrl} alt="" className="w-12 h-12 object-contain bg-white p-1 shrink-0" />
              : <Mark size={48} />}
            <div className="min-w-0 text-left">
              {schoolSettings?.schoolId !== 'global-superadmin' && schoolSettings?.schoolName && <p className="max-w-none text-left m-0 text-[10.5px] font-bold uppercase tracking-[.22em] text-gold-400">{tr("Hirzul Amani")}</p>}
              <p className="max-w-none text-left m-0 font-heading text-2xl leading-tight truncate" style={{ color: '#ffffff' }}>
                {schoolSettings?.schoolId !== 'global-superadmin' && schoolSettings?.schoolName ? schoolSettings.schoolName : tr("Hirzul Amani")}
              </p>
            </div>
          </div>
          <p className="relative mt-4 max-w-none text-left m-0 font-heading text-lg text-lapis-100">{tr("Memorise.")}{" "}<span className="text-gold-400 italic">{tr("Revise.")}</span>{" "}{tr("Recite.")}</p>
        </div>

        <div className="hidden md:block absolute top-6 right-6 z-20">
          <PWAInstallButton variant="icon" showText={true} />
        </div>

        <div className="flex-1 flex items-center justify-center md:p-8 px-4 pb-8 -mt-10 md:mt-0">
        <div className="w-full max-w-md bg-white md:bg-transparent rounded-3xl md:rounded-none shadow-xl md:shadow-none border border-slate-100 md:border-0 p-6 md:p-0 relative z-10">
          <div className="mb-6 md:mb-10 text-center md:text-left">
            <h3 className="font-heading font-medium text-3xl md:text-4xl text-lapis-800 mb-1 md:mb-2 text-center md:text-left">{tr("Sign in")}</h3>
            <p className="text-slate-600 font-medium max-w-none text-center md:text-left">{tr("Enter your username and password to continue.")}</p>
            {!urlSlug && schoolSlug && PLATFORM_HOSTS.includes(window.location.hostname) && schoolSettings?.schoolId && schoolSettings.schoolId !== 'global-superadmin' && (
              <p className="mt-2 text-sm text-gray-500">{tr("Signing in to")}{" "}<span className="font-bold text-gray-800">{schoolSettings.schoolName}</span>.{' '}
                <button type="button" onClick={switchSchool} className="font-black text-primary hover:underline">{tr("Not your school? Switch school")}</button>
              </p>
            )}
            {/* Server warm-up status — informational only, never blocks login */}
            {warmingUp && (
              <div className="mt-3 flex items-center gap-2 text-amber-600 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                <div className="w-3 h-3 border-2 border-amber-400 border-t-transparent rounded-full animate-spin flex-shrink-0"></div>
                <span className="text-xs font-bold">{tr("Warming up server in background — you can still log in now.")}</span>
              </div>
            )}
          </div>

          <form className="space-y-6" onSubmit={step === 1 ? handleIdentify : handleSubmit}>
            {error && (
              <div className="bg-red-50 border-l-4 border-red-500 text-red-700 px-4 py-3 rounded-xl flex items-center gap-3 animate-shake">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" /></svg>
                <span className="text-sm font-bold">{error}</span>
              </div>
            )}

            <div className="space-y-4">
              {step === 1 && (
                <div>
                  <label className="block text-xs font-black uppercase tracking-[0.2em] text-gray-500 mb-2">{tr("Username / Admission No / Email")}</label>
                  <div className="flex items-stretch gap-2">
                  <div className="relative group flex-1 min-w-0">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400 group-focus-within:text-primary transition-colors">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                    </span>
                    <input
                      id="username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={tr("Enter ID or Email")}
                      className="block w-full pl-10 pr-4 py-4 bg-white border border-gray-200 rounded-2xl shadow-sm focus:ring-2 focus:ring-primary focus:border-primary transition-all font-medium"
                    />
                  </div>
                  {/* Permanent install button, always visible beside the username field */}
                  
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3">
                  <label className="block text-xs font-black uppercase tracking-[0.2em] text-gray-500 mb-2">{tr("Select Your School")}</label>
                  <div className="grid grid-cols-1 gap-3">
                    {matchedSchools.map(school => (
                      <button
                        key={school.id}
                        type="button"
                        onClick={() => handleSchoolSelect(school)}
                        className="flex items-center gap-4 p-4 text-left border-2 border-gray-100 rounded-2xl hover:border-primary hover:bg-gray-50 transition-all group"
                      >
                        <div className="w-12 h-12 rounded-xl bg-gray-100 flex-shrink-0 flex items-center justify-center overflow-hidden border border-gray-200">
                          {school.logoUrl ? (
                            <img 
                              src={getLogoUrl(school.logoUrl)} 
                              alt="" 
                              className="w-full h-full object-contain"
                              onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
                            />
                          ) : null}
                          <span 
                            className="text-xl font-black text-gray-300"
                            style={{ display: school.logoUrl ? 'none' : 'flex' }}
                          >
                            {school.name.charAt(0)}
                          </span>
                        </div>
                        <div>
                          <h4 className="font-bold text-gray-900 group-hover:text-primary transition-colors">{school.name}</h4>
                          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{school.slug}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                  <button onClick={resetFlow} type="button" className="text-xs font-bold text-gray-400 hover:text-primary mt-2 flex items-center gap-1">
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>{" "}{tr("Use a different ID")}</button>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4 animate-fadeIn">
                  {/* School Identity Card or Global Access Badge */}
                  {selectedSchool ? (
                    <div className="flex items-center gap-4 p-4 bg-emerald-50 rounded-2xl border border-emerald-100 relative group">
                      <div className="w-12 h-12 rounded-xl bg-white flex-shrink-0 flex items-center justify-center overflow-hidden border border-emerald-200">
                        {selectedSchool?.logoUrl ? (
                          <img 
                            src={getLogoUrl(selectedSchool.logoUrl)} 
                            alt=""
                            className="w-full h-full object-contain"
                            onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
                          />
                        ) : null}
                        <span 
                          className="text-xl font-black text-emerald-300"
                          style={{ display: selectedSchool?.logoUrl ? 'none' : 'flex' }}
                        >
                          {selectedSchool?.name.charAt(0)}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest leading-none mb-1">{tr("Logging into")}</p>
                        <h4 className="font-bold text-gray-900 truncate">{selectedSchool?.name}</h4>
                      </div>
                      <button
                        type="button"
                        onClick={resetFlow}
                        className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-3 py-1.5 rounded-lg hover:bg-emerald-200 transition-colors"
                      >{tr("Change")}</button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-4 p-4 bg-purple-50 rounded-2xl border border-purple-100 relative group">
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-purple-500 to-purple-700 flex-shrink-0 flex items-center justify-center">
                        <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-6-3a2 2 0 11-4 0 2 2 0 014 0zm-2 4a5 5 0 00-4.546 2.916A5.986 5.986 0 0010 16a5.986 5.986 0 004.546-2.084A5 5 0 0010 11z" clipRule="evenodd" />
                        </svg>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[9px] font-black text-purple-600 uppercase tracking-widest leading-none mb-1">{tr("Global Access")}</p>
                        <h4 className="font-bold text-gray-900">{tr("System Administrator")}</h4>
                      </div>
                      <button
                        type="button"
                        onClick={resetFlow}
                        className="text-[10px] font-bold text-purple-700 bg-purple-100 px-3 py-1.5 rounded-lg hover:bg-purple-200 transition-colors"
                      >{tr("Change")}</button>
                    </div>
                  )}

                  <p className="text-sm text-gray-500">{tr("Signing in as")}{" "}<span className="font-bold text-gray-800 break-all">{username.trim()}</span>
                  </p>

                  <div>
                    <label className="block text-xs font-black uppercase tracking-[0.2em] text-gray-500 mb-2">{tr("Secret Password")}</label>
                    <div className="relative group">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400 group-focus-within:text-primary transition-colors">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                      </span>
                      <input
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        required
                        autoFocus
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyUp={(e) => setCapsLock(!!(e.getModifierState && e.getModifierState('CapsLock')))}
                        onBlur={() => setCapsLock(false)}
                        placeholder="••••••••"
                        className="block w-full pl-10 pr-12 py-4 bg-white border border-gray-200 rounded-2xl shadow-sm focus:ring-2 focus:ring-primary focus:border-primary transition-all font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-400 hover:text-primary transition-colors"
                      >
                        {showPassword ? (
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.06m2.72-2.31c1.022-.641 2.222-1.03 3.51-1.07M15 12a3 3 0 11-6 0 3 3 0 016 0zm6.362 1.54a9.959 9.959 0 01-4.598 5.49M5.433 5.433l13.134 13.134" /></svg>
                        ) : (
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                        )}
                      </button>
                    </div>
                    {capsLock && (
                      <p className="mt-2 text-xs font-bold text-amber-600" role="alert">{tr("Caps Lock is on. Passwords are case-sensitive.")}</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {step !== 2 && (
              <button
                type="submit"
                disabled={loading}
                className={`w-full py-4 bg-lapis-700 hover:bg-lapis-800 text-white font-bold border-b-4 border-gold-400 transition-colors ${
                  loading ? 'opacity-70 cursor-not-allowed' : 'hover:bg-primary'
                }`}
              >
                {loading ? (
                  <div className="flex items-center justify-center gap-3 py-2">
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    <span>
                      {slowLoading
                        ? step === 1 ? tr("Searching...") : tr("Verifying...")
                        : step === 1 ? tr("Identifying...") : tr("Authenticating...")}
                    </span>
                  </div>
                ) : (
                  step === 1 ? tr("Identify Account") : tr("Access Your Portal")
                )}
              </button>
            )}

            {step !== 2 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowHelp(v => !v)}
                  aria-expanded={showHelp}
                  className="text-sm font-black text-primary hover:text-accent transition-colors"
                >{tr("Forgot your password or can't log in?")}</button>
                {showHelp && (
                  <div className="mt-3 bg-white border border-gray-200 rounded-2xl p-4 text-sm text-gray-600 leading-relaxed">
                    <p>{tr("Passwords are reset by your school. Ask the school office to reset yours and give you a new login slip, then sign in again.")}</p>
                    {step === 3 && selectedSchool ? (
                      resetSent ? (
                        <p className="mt-3 font-bold text-emerald-700">{tr("Request sent. The school office will reset your password and give you the new one. Then come back and sign in with it.")}</p>
                      ) : (
                        <div className="mt-3">
                          <button
                            type="button"
                            onClick={requestPasswordReset}
                            disabled={resetSending}
                            className="px-4 py-2 bg-gray-900 text-white rounded-xl text-sm font-bold hover:bg-primary transition-colors disabled:opacity-60"
                          >
                            {resetSending ? tr("Sending...") : tr("Ask the school to reset my password")}
                          </button>
                          {resetError && <p className="mt-2 text-xs font-bold text-red-600" role="alert">{resetError}</p>}
                        </div>
                      )
                    ) : (
                      <p className="mt-2 text-xs text-gray-500">{tr("Enter your ID and press Identify Account first. You can then send a reset request to your school from the next screen.")}</p>
                    )}
                    {schoolSettings?.schoolId !== 'global-superadmin' && (schoolSettings?.schoolPhone || schoolSettings?.schoolEmail) && (
                      <p className="mt-2 font-bold text-gray-700">
                        {schoolSettings?.schoolPhone && (
                          <a href={`tel:${schoolSettings.schoolPhone}`} className="text-primary hover:underline mr-4">{tr("Call")}{" "}{schoolSettings.schoolPhone}</a>
                        )}
                        {schoolSettings?.schoolEmail && (
                          <a href={`mailto:${schoolSettings.schoolEmail}`} className="text-primary hover:underline">{tr("Email the school")}</a>
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

          </form>

          {/* Quick links for visitors without an account (only when we know which school this is) */}
          {schoolSlug && schoolSettings?.schoolId !== 'global-superadmin' && (
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-bold">
              <Link to={`/${schoolSlug}`} className="text-gray-600 hover:text-primary transition-colors">{tr("School website")}</Link>
              <Link to={`/${schoolSlug}/admissions`} className="text-gray-600 hover:text-primary transition-colors">{tr("Apply for admission")}</Link>
              <Link to={`/${schoolSlug}/contact`} className="text-gray-600 hover:text-primary transition-colors">{tr("Contact the school")}</Link>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-4">
            <div className="h-[1px] bg-gray-200 flex-1"></div>
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">{tr("or explore")}</span>
            <div className="h-[1px] bg-gray-200 flex-1"></div>
          </div>

          {/* The demo is for visitors. On a school's own sign-in page (or a phone that remembers a school) it would
              only confuse parents and students, and it replaces their real session. */}
          {import.meta.env.VITE_ENABLE_DEMO === 'true' && (!urlSlug && (!schoolSlug || schoolSlug === 'demo')) && (
          <button
            onClick={() => navigate('/demo')}
            disabled={loading}
            className="w-full mt-4 py-4 bg-white text-gray-900 border-2 border-gray-100 rounded-2xl font-black shadow-sm transform transition-all hover:border-primary hover:text-primary active:scale-[0.98] flex items-center justify-center gap-3 group"
          >
            <FiGlobe className="group-hover:animate-spin-slow" />{tr("Try Live Demo (No Login Required)")}</button>
          )}

          <div className="mt-4">
            <PWAInstallButton variant="banner" />
          </div>

          <div className="mt-12 text-center">
            <p className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-4">{tr("Secure Sign-in")}</p>
            <div className="flex justify-center gap-6 text-gray-300">
              <span className="flex items-center gap-1 text-[10px] font-bold"><svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z" /><path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z" /></svg>{" "}{tr("SSL PROTECTED")}</span>
            </div>
          </div>
        </div>
        </div>

        {/* Footer: what you can follow here, how to reach us */}
        <div className="px-6 md:px-10 pb-24 pt-2">
          <p className="m-0 max-w-none text-left text-[11px] font-bold uppercase tracking-[.22em] text-gold-700 mb-3">{tr("Inside your account")}</p>
          <ul className="list-none p-0 m-0 border-t-2 border-lapis-700">
            {[
              { t: 'Results', d: 'Report cards and progress', n: '01' },
              { t: 'Fees', d: 'Pay and keep receipts', n: '02' },
              { t: 'Attendance', d: 'Daily records', n: '03' },
              { t: 'Messages', d: 'Notices from the school', n: '04' },
            ].map(f => (
              <li key={f.t} className="grid grid-cols-[34px_1fr] items-baseline gap-2 py-3 border-b border-lapis-100 text-left">
                <span className="font-heading text-gold-700 text-sm">{f.n}</span>
                <span>
                  <span className="font-heading text-lg text-lapis-800 leading-none">{f.t}</span>
                  <span className="block text-sm text-slate-600 mt-0.5">{f.d}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-6 bg-lapis-800 text-white border-t-[3px] border-gold-400 p-5 text-left">
            <p className="m-0 max-w-none text-left font-heading text-xl leading-tight">{tr("Need help?")}</p>
            <div className="mt-3 space-y-2 text-sm">
              <a href={CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 text-white hover:text-gold-400 transition-colors">
                <FaWhatsapp className="w-4 h-4 text-[#25D366] shrink-0" />{" "}{tr("WhatsApp")}{" "}{CONTACT.whatsappDisplay}
              </a>
              <a href={`mailto:${CONTACT.email}`} className="flex items-center gap-2.5 text-white hover:text-gold-400 transition-colors break-all">
                <FiMail className="w-4 h-4 text-gold-400 shrink-0" /> {CONTACT.email}
              </a>
            </div>
          </div>

          <p className="mt-6 mb-0 max-w-none text-center text-[11px] uppercase tracking-[.18em] text-slate-500">{tr("Powered by")}{" "}<span className="font-bold text-lapis-700">{tr("EduTech")}</span>
          </p>
        </div>
      </div>
    </div>
    <ContactFab />
    <LoginAdvertSection />
    <SchoolShowcase />
  </div>

  );
};

export default Login;
