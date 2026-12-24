import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  FiHome, FiBookOpen, FiEdit3, FiClipboard, FiUserCheck, FiCheckSquare, FiFileText, FiMail, FiUsers, FiLayers, FiLink,
  FiBell, FiCreditCard, FiMic, FiSettings, FiGrid, FiMoreHorizontal, FiSearch, FiLogOut, FiKey, FiUser, FiDownload, FiChevronDown, FiX
} from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';
import { usePWA } from '../../context/PWAContext';
import { useSchoolSettings } from '../../hooks/useSchoolSettings';
import { API_BASE_URL } from '../../config';
import { isQuranOnlyUser, quranOnlyPathAllowed, quranHomeFor } from '../../utils/quranOnly';
import NotificationBell from '../NotificationBell';
import LanguageToggle from '../LanguageToggle';
import CommandPalette from '../CommandPalette';
import Mark from './Mark';
import { navFor, ROLE_LABEL } from './navConfig';
import { t } from '../../i18n';

const ICONS = {
  home: FiHome, book: FiBookOpen, sheet: FiClipboard, attend: FiUserCheck, pen: FiEdit3, check: FiCheckSquare, file: FiFileText, mail: FiMail,
  users: FiUsers, layers: FiLayers, link: FiLink, bell: FiBell, cash: FiCreditCard, mic: FiMic, cog: FiSettings, platform: FiGrid
};
const Icon = ({ name, className = 'w-5 h-5' }) => { const C = ICONS[name] || FiBookOpen; return <C className={className} aria-hidden="true" />; };

const initials = user => `${(user?.firstName || user?.username || '?')[0] || ''}${(user?.lastName || '')[0] || ''}`.toUpperCase();

// The app frame. No sidebar: a slim bar on top, the person's few sections as tabs under it, and on phones a bar at the bottom.
const AppShell = () => {
  const { user, logout, isImpersonating, returnToAdmin } = useAuth();
  const { isInstalled, installApp } = usePWA();
  const { settings } = useSchoolSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
  const [moreOpen, setMoreOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuRef = useRef(null);
  const manageRef = useRef(null);

  const nav = useMemo(() => navFor(user), [user?.role]);
  const isDemo = user?.username === 'demo_admin';
  const staff = ['admin', 'sub_admin', 'principal', 'teacher'].includes(user?.role);

  // A Qur'an-only person who lands on a page outside their allowed list is sent home.
  const quranOnlyUser = isQuranOnlyUser(user);
  const blocked = quranOnlyUser && !quranOnlyPathAllowed(location.pathname);
  useEffect(() => { if (blocked) navigate(quranHomeFor(user), { replace: true }); }, [blocked, user?.role]);

  // Close menus on navigation, and on a click or Escape outside them.
  useEffect(() => { setMenuOpen(false); setManageOpen(false); setMoreOpen(false); }, [location.pathname]);
  useEffect(() => {
    const onDown = e => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
      if (manageRef.current && !manageRef.current.contains(e.target)) setManageOpen(false);
    };
    const onKey = e => { if (e.key === 'Escape') { setMenuOpen(false); setManageOpen(false); setMoreOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, []);

  // Ctrl+K opens quick search for staff.
  useEffect(() => {
    if (!staff) return undefined;
    const onKey = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(o => !o); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [staff]);

  const signOut = async () => {
    const result = await logout();
    const slug = result?.schoolSlug;
    navigate(slug ? `/${slug}/login` : '/login');
  };

  const logoUrl = settings?.logoUrl
    ? (/^(https?:|data:)/.test(settings.logoUrl)
      ? settings.logoUrl
      : `${String(API_BASE_URL || '').replace(/\/$/, '')}${settings.logoUrl.startsWith('/') ? settings.logoUrl : `/${settings.logoUrl}`}`)
    : null;
  const title = user?.role === 'superadmin' ? 'Platform console' : (settings?.schoolName || user?.schoolName || user?.school?.name || 'Hirzul Amani');

  const palettePages = [...nav.primary, ...nav.manage].map(i => ({ label: i.label, path: i.to }));
  const profilePath = '/dashboard/profile';
  const hasProfile = user?.role !== 'superadmin';

  const tabClass = ({ isActive }) =>
    `relative flex items-center gap-2 h-11 px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
      isActive ? 'text-white after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:bg-gold-400' : 'text-lapis-200 hover:text-white'}`;

  // Bottom bar on phones: up to four sections and "More" for the rest.
  const all = [...nav.primary, ...nav.manage];
  const needMore = all.length + (hasProfile ? 1 : 0) > 5;
  const bottom = needMore ? nav.primary.slice(0, 4) : nav.primary;
  const rest = needMore ? [...nav.primary.slice(4), ...nav.manage] : [];

  const bottomClass = ({ isActive }) =>
    `relative flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-full text-[10.5px] font-semibold ${
      isActive ? 'text-lapis-700 before:absolute before:top-0 before:inset-x-4 before:h-[3px] before:bg-gold-400' : 'text-slate-500'}`;

  return (
    <div className="min-h-screen bg-paper text-ink print:bg-white">
      {staff && <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} pages={palettePages} role={user.role} />}

      {isImpersonating && (
        <div className="print:hidden bg-gold-400 text-lapis-900 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
          <span>{t("Viewing as")}{" "}{user?.firstName} {user?.lastName}</span>
          <button onClick={() => returnToAdmin()} className="bg-lapis-800 text-white px-3 py-1 text-xs font-bold uppercase tracking-wider hover:bg-lapis-900">{t("Return to owner")}</button>
        </div>
      )}
      {isDemo && (
        <div className="print:hidden bg-gold-100 text-gold-800 px-4 py-1.5 text-xs font-semibold text-center">{t("Demonstration school: you can look around, but changes are switched off.")}</div>
      )}

      <header className="print:hidden sticky top-0 z-40 shadow-[0_1px_0_rgba(201,162,74,.5)]">
        <div className="bg-lapis-800">
          <div className="max-w-6xl mx-auto h-14 px-4 sm:px-6 flex items-center gap-3">
            <NavLink to={quranHomeFor(user) === '/dashboard/profile' && user?.role === 'superadmin' ? '/dashboard/superadmin' : quranHomeFor(user)} className="flex items-center gap-3 min-w-0" aria-label={t("Home")}>
              {logoUrl
                ? <img src={logoUrl} alt="" className="h-8 w-8 object-contain bg-white p-0.5 shrink-0" />
                : <Mark size={32} />}
              <span className="min-w-0 leading-tight text-left">
                <span className="block font-heading text-[17px] text-white truncate">{title}</span>
                <span className="block text-[9.5px] font-bold tracking-[.22em] text-gold-400 uppercase">{t("Hirzul Amani")}</span>
              </span>
            </NavLink>

            <div className="ml-auto flex items-center gap-1.5">
              {staff && (
                <button onClick={() => setPaletteOpen(true)} className="hidden md:flex items-center gap-2 h-9 px-3 text-lapis-200 hover:text-white border border-lapis-600 text-xs" aria-label={t("Quick search")}>
                  <FiSearch className="w-4 h-4" />{" "}{t("Jump to…")}{" "}<kbd className="text-[10px] text-lapis-300 border border-lapis-600 px-1">{t("Ctrl K")}</kbd>
                </button>
              )}
              <LanguageToggle className="!bg-transparent !text-lapis-100 !border-lapis-600 hover:!border-lapis-400" />
              {staff && <div className="text-lapis-100 [&_button]:text-lapis-100"><NotificationBell /></div>}

              <div className="relative" ref={menuRef}>
                <button onClick={() => setMenuOpen(o => !o)} aria-haspopup="menu" aria-expanded={menuOpen}
                  className="flex items-center gap-2 h-10 pl-1 pr-2 text-white hover:bg-lapis-700">
                  <span className="h-8 w-8 rounded-full bg-gold-400 text-lapis-900 grid place-items-center text-xs font-extrabold">{initials(user)}</span>
                  <FiChevronDown className="w-4 h-4 text-lapis-200 hidden sm:block" />
                </button>
                {menuOpen && (
                  <div role="menu" className="absolute right-0 mt-1 w-64 bg-white text-ink border border-lapis-200 shadow-lg">
                    <div className="px-4 py-3 border-b border-lapis-100 text-left">
                      <p className="font-heading text-base text-lapis-800 leading-tight max-w-none text-left truncate">{user?.firstName} {user?.lastName}</p>
                      <p className="text-xs text-slate-500 max-w-none text-left">{t(ROLE_LABEL[user?.role] || user?.role)} · @{user?.username}</p>
                    </div>
                    {hasProfile && <button role="menuitem" onClick={() => navigate(profilePath)} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-lapis-50 text-left"><FiUser className="w-4 h-4 text-lapis-500" />{" "}{t("My profile")}</button>}
                    <button role="menuitem" onClick={() => navigate('/dashboard/change-password')} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-lapis-50 text-left"><FiKey className="w-4 h-4 text-lapis-500" />{" "}{t("Change password")}</button>
                    {!isInstalled && <button role="menuitem" onClick={installApp} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-lapis-50 text-left"><FiDownload className="w-4 h-4 text-lapis-500" />{" "}{t("Install the app")}</button>}
                    <button role="menuitem" onClick={signOut} className="w-full flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gold-50 text-left border-t border-lapis-100 font-semibold text-lapis-800"><FiLogOut className="w-4 h-4" />{" "}{t("Sign out")}</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {nav.primary.length > 1 && (
          <nav aria-label={t("Sections")} className="hidden md:block bg-lapis-700">
            <div className="max-w-6xl mx-auto px-3 sm:px-5 flex items-stretch">
              <div className="flex items-stretch overflow-x-auto flex-1 min-w-0">
              {nav.primary.map(i => (
                <NavLink key={i.to} to={i.to} end={i.label === 'Home'} className={tabClass}><Icon name={i.icon} className="w-4 h-4" />{t(i.label)}</NavLink>
              ))}
              </div>
              {nav.manage.length > 0 && (
                <div className="relative shrink-0 border-l border-lapis-600" ref={manageRef}>
                  <button onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenuPos({ top: r.bottom, right: Math.max(8, window.innerWidth - r.right) }); setManageOpen(o => !o); }} aria-haspopup="menu" aria-expanded={manageOpen}
                    className={`flex items-center gap-2 h-11 px-3.5 text-[13px] font-semibold ${nav.manage.some(m => location.pathname.startsWith(m.to)) ? 'text-white' : 'text-lapis-200 hover:text-white'}`}>
                    <FiSettings className="w-4 h-4" /> {nav.manageLabel || t("Manage")} <FiChevronDown className="w-3.5 h-3.5" />
                  </button>
                  {manageOpen && (
                    <div role="menu" style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }} className="w-60 max-h-[70vh] overflow-y-auto bg-white border border-lapis-200 shadow-lg z-50">
                      {nav.manage.map(m => (
                        <NavLink key={m.to} to={m.to} role="menuitem" onClick={() => setManageOpen(false)}
                          className={({ isActive }) => `flex items-center gap-3 px-4 py-2.5 text-sm ${isActive ? 'bg-lapis-50 text-lapis-800 font-bold' : 'text-ink hover:bg-lapis-50'}`}>
                          <Icon name={m.icon} className="w-4 h-4 text-lapis-500" />{t(m.label)}
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </nav>
        )}
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-8 pb-28 md:pb-12 print:p-0 print:max-w-none">
        {blocked ? null : <Outlet />}
      </main>

      <footer className="print:hidden hidden md:block border-t border-lapis-100 py-4 text-center text-xs text-slate-500">
        <span className="inline-flex items-center gap-2"><Mark size={14} tile={false} className="opacity-70" />{" "}{t("Hirzul Amani")}</span>
      </footer>

      {/* Phones: the bar at the bottom */}
      <nav aria-label={t("Sections")} className="print:hidden md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white border-t border-lapis-200 flex pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(22,48,90,.08)]">
        {bottom.map(i => (
          <NavLink key={i.to} to={i.to} end={i.label === 'Home'} className={bottomClass}><Icon name={i.icon} className="w-5 h-5" />{t(i.label)}</NavLink>
        ))}
        {hasProfile && !needMore && (
          <NavLink to={profilePath} className={bottomClass}><FiUser className="w-5 h-5" />{t("Profile")}</NavLink>
        )}
        {needMore && (
          <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center justify-center gap-0.5 flex-1 text-[10.5px] font-semibold text-slate-500"><FiMoreHorizontal className="w-5 h-5" />{t("More")}</button>
        )}
      </nav>

      {moreOpen && (
        <div className="print:hidden md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("More sections")}>
          <button className="absolute inset-0 bg-lapis-900/50" onClick={() => setMoreOpen(false)} aria-label={t("Close")} />
          <div className="absolute bottom-0 inset-x-0 bg-white max-h-[80vh] overflow-y-auto border-t-4 border-gold-400">
            <div className="flex items-center justify-between px-4 py-3 border-b border-lapis-100">
              <span className="font-heading text-lg text-lapis-800">{t("All sections")}</span>
              <button onClick={() => setMoreOpen(false)} className="p-2 text-slate-500" aria-label={t("Close")}><FiX className="w-5 h-5" /></button>
            </div>
            {rest.map(i => (
              <NavLink key={i.to} to={i.to} className={({ isActive }) => `flex items-center gap-3 px-5 py-3.5 text-[15px] border-b border-lapis-50 ${isActive ? 'bg-lapis-50 text-lapis-800 font-bold' : 'text-ink'}`}>
                <Icon name={i.icon} className="w-5 h-5 text-lapis-500" />{t(i.label)}
              </NavLink>
            ))}
            {hasProfile && <NavLink to={profilePath} className="flex items-center gap-3 px-5 py-3.5 text-[15px] border-b border-lapis-50"><FiUser className="w-5 h-5 text-lapis-500" />{t("My profile")}</NavLink>}
            <button onClick={signOut} className="w-full flex items-center gap-3 px-5 py-4 text-[15px] font-semibold text-lapis-800 text-left"><FiLogOut className="w-5 h-5" />{t("Sign out")}</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AppShell;
