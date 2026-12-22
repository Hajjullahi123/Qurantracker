import { useEffect } from 'react';

// Puts a count (shown as a dot or number by the phone) on the installed app icon.
// Works where the Badging API exists (Android Chrome, iPhone/iPad home-screen apps from iOS 16.4,
// desktop Chrome and Edge). Elsewhere it does nothing.
export default function useAppBadge(count) {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('setAppBadge' in navigator)) return;
    const n = Math.max(0, Number(count) || 0);
    const job = n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge();
    if (job && job.catch) job.catch(() => { /* badge is optional */ });
  }, [count]);

  // Signing out or closing the layout removes the badge
  useEffect(() => () => {
    if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
      const job = navigator.clearAppBadge();
      if (job && job.catch) job.catch(() => {});
    }
  }, []);
}
