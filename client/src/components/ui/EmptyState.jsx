import React from 'react';

/**
 * Friendly message for a list or page with nothing to show.
 * <EmptyState title="No records yet" message="Promoted students will appear here." action={<button>...</button>} />
 */
const EmptyState = ({ icon, title, message, action, className = '' }) => (
  <div className={`flex flex-col items-center justify-center text-center px-6 py-12 ${className}`}>
    <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
      {icon || (
        <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-4l-2 3h-4l-2-3H4" />
        </svg>
      )}
    </div>
    {title && <h3 className="text-lg font-bold text-gray-900">{title}</h3>}
    {message && <p className="mt-1 text-sm text-gray-500 max-w-sm">{message}</p>}
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export default EmptyState;
