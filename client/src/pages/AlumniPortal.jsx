import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api, API_BASE_URL } from '../api';
import useSchoolSettings from '../hooks/useSchoolSettings';

const AlumniPortal = () => {
  const { settings } = useSchoolSettings();
  const [stories, setStories] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (settings?.schoolId) {
      fetchStories(settings.schoolId);
      fetchStats(settings.schoolId);
    }
  }, [settings?.schoolId]);

  // Real numbers from the school's own records
  const fetchStats = async (schoolId) => {
    try {
      const response = await api.get(`/api/alumni/public-stats?school=${schoolId}`);
      if (response.ok) setStats(await response.json());
    } catch (error) {
      console.error('Failed to fetch alumni numbers');
    }
  };

  const fetchStories = async (schoolId) => {
    try {
      const response = await api.get(`/api/alumni/stories?school=${schoolId}`);
      const data = await response.json();
      setStories(data);
    } catch (error) {
      console.error('Failed to fetch stories');
    } finally {
      setLoading(false);
    }
  };

  const slug = settings?.schoolSlug;
  const homeHref = slug ? `/${slug}` : '/';
  const contactHref = slug ? `/${slug}/contact` : '/contact';
  const schoolName = settings?.schoolName || 'our school';
  const resolveImg = (u) => (u ? (u.startsWith('data:') || u.startsWith('http') ? u : `${API_BASE_URL}${u}`) : null);
  const statItems = stats
    ? [
        { n: stats.alumni, label: 'Alumni in the directory' },
        { n: stats.classes, label: 'Graduating classes' },
        { n: stats.stories, label: 'Success stories' }
      ].filter(x => x.n > 0)
    : [];

  const features = [
    {
      to: '/alumni/directory',
      title: 'Find classmates',
      text: 'Search graduates by name, class year, company or skill.',
      icon: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z'
    },
    {
      to: '/alumni/yearbook',
      title: 'Browse the yearbook',
      text: 'Look back at each graduating class and the teachers who taught them.',
      icon: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253'
    },
    {
      to: '/alumni/login',
      title: 'Update your profile',
      text: 'Sign in to share your career, add a photo and tell your story.',
      icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z'
    }
  ];

  const pillNav = 'inline-flex items-center gap-2 text-white text-sm font-semibold bg-white/15 hover:bg-white/25 backdrop-blur px-4 py-2 rounded-full border border-white/25 transition-colors';

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans selection:bg-primary/20">
      {/* Hero */}
      <header className="relative bg-primary text-white overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-black/0 via-black/10 to-black/35" aria-hidden="true"></div>
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)', backgroundSize: '22px 22px' }}
          aria-hidden="true"
        ></div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <nav className="flex items-center justify-between gap-3 py-5">
            <Link to={homeHref} className={pillNav}>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
              Main Website
            </Link>
            <div className="flex items-center gap-2.5 bg-white/15 backdrop-blur px-3 py-1.5 rounded-full border border-white/25 min-w-0">
              <div className="w-7 h-7 bg-white rounded-md overflow-hidden flex items-center justify-center shrink-0">
                {settings?.logoUrl ? (
                  <img src={resolveImg(settings.logoUrl)} alt="" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-primary font-black text-[10px]">
                    {settings?.schoolName?.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'S'}
                  </span>
                )}
              </div>
              <span className="hidden sm:block font-semibold text-sm truncate max-w-[16rem]">{settings?.schoolName}</span>
            </div>
          </nav>

          <div className="text-center max-w-3xl mx-auto pt-8 pb-14 md:pt-12 md:pb-20">
            <p className="inline-block text-xs font-semibold tracking-wide bg-white/15 border border-white/25 rounded-full px-3 py-1 mb-5">
              Alumni Network
            </p>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold leading-tight tracking-tight">
              Stay connected with <span className="text-amber-300">{schoolName}</span>
            </h1>
            <p className="mt-4 text-base md:text-lg text-white/85 leading-relaxed">
              Reconnect with fellow graduates, mentor current students and stay close to the school that shaped you.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row sm:flex-wrap justify-center gap-3">
              <Link to="/alumni/directory" className="inline-flex items-center justify-center gap-2 bg-white text-gray-900 px-6 py-3 rounded-xl font-semibold text-sm shadow-md hover:bg-gray-100 transition-colors">
                Search the directory
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
              </Link>
              <Link to="/alumni/yearbook" className="inline-flex items-center justify-center border border-white/60 text-white px-6 py-3 rounded-xl font-semibold text-sm hover:bg-white/15 transition-colors">
                View yearbook
              </Link>
              <Link to="/alumni/login" className="inline-flex items-center justify-center text-white/90 px-6 py-3 rounded-xl font-semibold text-sm hover:bg-white/15 transition-colors">
                Alumni sign in
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Real numbers only */}
        {statItems.length > 0 && (
          <section className="relative z-10 -mt-8 max-w-4xl mx-auto px-4">
            <div className="bg-white rounded-2xl shadow-lg border border-gray-100 grid divide-x divide-gray-100" style={{ gridTemplateColumns: `repeat(${statItems.length}, minmax(0, 1fr))` }}>
              {statItems.map(x => (
                <div key={x.label} className="text-center px-2 py-5 sm:py-6">
                  <div className="text-3xl sm:text-4xl font-extrabold text-primary">{x.n}</div>
                  <div className="mt-1 text-[11px] sm:text-sm text-gray-500 font-medium">{x.label}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* What you can do */}
        <section className={`max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 ${statItems.length > 0 ? 'pt-12' : 'pt-10'}`}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {features.map(f => (
              <Link key={f.to} to={f.to} className="group bg-white rounded-2xl border border-gray-100 p-4 md:p-5 shadow-sm hover:shadow-md hover:border-primary/30 transition flex md:block items-start gap-4">
                <span className="w-10 h-10 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center md:mb-3">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={f.icon} /></svg>
                </span>
                <div className="min-w-0">
                <h3 className="font-bold text-gray-900">{f.title}</h3>
                <p className="text-sm text-gray-500 mt-1 leading-relaxed">{f.text}</p>
                <span className="hidden md:inline-flex items-center gap-1 mt-3 text-sm font-semibold text-primary">
                  Open
                  <svg className="w-4 h-4 transition-transform group-hover:translate-x-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Success stories */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-6">
            <div>
              <p className="text-xs font-semibold text-primary uppercase tracking-wide mb-1">Alumni spotlights</p>
              <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900">Inspiration and success</h2>
            </div>
            <Link to="/alumni/directory" className="text-sm font-semibold text-primary hover:underline">View all graduates &rarr;</Link>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
            </div>
          ) : stories.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {stories.map(story => {
                const img = resolveImg(story.imageUrl);
                return (
                  <article key={story.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col hover:shadow-md transition-shadow">
                    <div className="h-48 relative bg-gradient-to-br from-primary to-primary/60">
                      {img ? (
                        <img src={img} alt={story.alumniName} className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/80 text-5xl font-black" aria-hidden="true">
                          {(story.alumniName || '?').trim().charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span className="absolute top-3 right-3 bg-white/90 text-gray-800 text-xs font-semibold px-2.5 py-1 rounded-full">
                        Class of {story.graduationYear}
                      </span>
                    </div>
                    <div className="p-5 flex-1 flex flex-col">
                      <h3 className="text-lg font-bold text-gray-900 leading-snug">{story.title}</h3>
                      <p className="text-xs text-gray-500 mt-0.5 mb-3">By {story.alumniName}</p>
                      <p className="text-sm text-gray-600 leading-relaxed line-clamp-4">{story.content}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-dashed border-gray-300 px-6 py-8 text-center">
              <p className="font-semibold text-gray-900">No stories have been shared yet</p>
              <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
                Graduates can share their career journey with current students after signing in.
              </p>
              <Link to="/alumni/login" className="inline-block mt-3 text-sm font-semibold text-primary hover:underline">
                Sign in to share your story &rarr;
              </Link>
            </div>
          )}
        </section>

        {/* Call to action */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-14">
          <div className="rounded-2xl bg-primary/5 border border-primary/15 px-6 py-8 sm:px-10 sm:py-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900">Graduated from {schoolName}?</h2>
              <p className="text-sm sm:text-base text-gray-600 mt-2 leading-relaxed">
                Sign in to join the directory, mentor current students and find old classmates. If you have no login yet, ask the school office.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 shrink-0">
              <Link to="/alumni/login" className="inline-flex items-center justify-center bg-primary text-white px-6 py-3 rounded-xl font-semibold text-sm hover:bg-primary/90 transition-colors">
                Alumni sign in
              </Link>
              <Link to={contactHref} className="inline-flex items-center justify-center bg-white border border-gray-300 text-gray-800 px-6 py-3 rounded-xl font-semibold text-sm hover:bg-gray-50 transition-colors">
                Contact the school office
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-gray-500">
          <span>&copy; {new Date().getFullYear()} {settings?.schoolName || ''}</span>
          <Link to={homeHref} className="font-semibold text-gray-700 hover:text-primary">&larr; Back to school website</Link>
        </div>
      </footer>
    </div>
  );
};

export default AlumniPortal;
