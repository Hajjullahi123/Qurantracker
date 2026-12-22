import React from 'react';

/**
 * A table on large screens, a list of cards on phones.
 *
 * columns: [{ key, header, render?(row), primary?, hideOnMobile?, className?, align? }]
 *   - primary: this column becomes the card title on phones (use for the name)
 *   - hideOnMobile: leave this column out of the phone card
 *   - a column with key 'actions' is shown at the bottom of the card
 * rows: array of objects; rowKey: (row) => unique id
 */
const cell = (col, row) => (col.render ? col.render(row) : row[col.key]);

const ResponsiveTable = ({ columns, rows, rowKey = (r) => r.id, emptyState = null, className = '' }) => {
  if (!rows || rows.length === 0) return emptyState;

  const primary = columns.find(c => c.primary) || columns[0];
  const actionsCol = columns.find(c => c.key === 'actions');
  const detailCols = columns.filter(c => c !== primary && c !== actionsCol && !c.hideOnMobile);

  return (
    <div className={className}>
      {/* Large screens: normal table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="min-w-full text-sm text-left">
          <thead className="text-xs text-gray-700 uppercase bg-gray-50 border-b border-gray-200">
            <tr>
              {columns.map(col => (
                <th key={col.key} scope="col" className={`px-6 py-4 ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''}`}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={rowKey(row)} className="hover:bg-gray-50 border-b border-gray-100">
                {columns.map(col => (
                  <td key={col.key} className={`px-6 py-4 ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''} ${col.className || ''}`}>
                    {col.key === 'actions'
                      ? <div className="flex flex-wrap items-center justify-end gap-3">{cell(col, row)}</div>
                      : cell(col, row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: one card per row */}
      <ul className="md:hidden divide-y divide-gray-100">
        {rows.map(row => (
          <li key={rowKey(row)} className="px-4 py-4">
            <div className="font-bold text-gray-900">{cell(primary, row)}</div>
            <dl className="mt-2 space-y-1.5">
              {detailCols.map(col => (
                <div key={col.key} className="flex items-start justify-between gap-4 text-sm">
                  <dt className="text-gray-500 flex-shrink-0">{col.header}</dt>
                  <dd className="text-gray-900 text-right min-w-0 break-words">{cell(col, row)}</dd>
                </div>
              ))}
            </dl>
            {actionsCol && <div className="mt-3 flex flex-wrap justify-end gap-3">{cell(actionsCol, row)}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ResponsiveTable;
