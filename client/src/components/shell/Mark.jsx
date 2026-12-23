import React from 'react';

// The Hirzul Amani mark: an open mushaf under a crescent. Drawn in code so it stays sharp at any size.
const Mark = ({ size = 32, tile = true, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" className={className} role="img" aria-label="Hirzul Amani" focusable="false">
    {tile && <rect width="512" height="512" rx="72" fill="#16305A" />}
    <path d="M248 392 C206 362 152 352 100 362 L100 196 C152 186 206 196 248 226 Z" fill="#F2F3F6" />
    <path d="M264 392 C306 362 360 352 412 362 L412 196 C360 186 306 196 264 226 Z" fill="#E5ECF7" />
    <path d="M100 384 C152 374 206 384 256 414 C306 384 360 374 412 384" fill="none" stroke="#C9A24A" strokeWidth="12" strokeLinecap="round" />
    <circle cx="256" cy="128" r="46" fill="#C9A24A" />
    <circle cx="274" cy="116" r="40" fill={tile ? '#16305A' : '#0F2342'} />
    <circle cx="318" cy="104" r="7" fill="#C9A24A" />
  </svg>
);

export default Mark;
