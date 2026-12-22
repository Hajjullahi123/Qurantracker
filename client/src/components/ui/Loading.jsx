import React from 'react';

/** A grey pulsing block. Use it to hold the place of text or a picture while data loads. */
export const SkeletonBlock = ({ className = '' }) => (
  <div className={`animate-pulse rounded-md bg-gray-200 ${className}`} aria-hidden="true" />
);

/** Placeholder rows for a table or list while it loads. */
export const SkeletonRows = ({ rows = 6, className = '' }) => (
  <div className={`space-y-3 p-4 ${className}`} role="status" aria-live="polite" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-4">
        <SkeletonBlock className="h-10 w-10 rounded-full flex-shrink-0" />
        <div className="flex-1 space-y-2">
          <SkeletonBlock className="h-3.5 w-1/3" />
          <SkeletonBlock className="h-3 w-2/3" />
        </div>
        <SkeletonBlock className="h-8 w-20 hidden sm:block" />
      </div>
    ))}
    <span className="sr-only">Loading...</span>
  </div>
);

/** Placeholder cards (for dashboards and summary numbers). */
export const SkeletonCards = ({ count = 4, className = '' }) => (
  <div className={`grid grid-cols-2 lg:grid-cols-4 gap-4 ${className}`} role="status" aria-live="polite" aria-label="Loading">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm space-y-3">
        <SkeletonBlock className="h-3 w-1/2" />
        <SkeletonBlock className="h-7 w-2/3" />
      </div>
    ))}
    <span className="sr-only">Loading...</span>
  </div>
);

/** Centred spinner for a whole page or panel. */
export const PageLoader = ({ label = 'Loading...' }) => (
  <div className="flex items-center justify-center gap-3 py-16 text-gray-500" role="status" aria-live="polite">
    <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    <span className="text-sm font-medium">{label}</span>
  </div>
);
