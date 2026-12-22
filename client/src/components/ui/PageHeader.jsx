import React from 'react';

/** Standard page title with an optional description and action buttons on the right. */
const PageHeader = ({ title, description, actions, className = '' }) => (
  <div className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6 sm:mb-8 ${className}`}>
    <div className="min-w-0">
      <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 leading-tight">{title}</h1>
      {description && <p className="mt-1 text-sm sm:text-base text-gray-600">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 sm:flex-shrink-0">{actions}</div>}
  </div>
);

export default PageHeader;
