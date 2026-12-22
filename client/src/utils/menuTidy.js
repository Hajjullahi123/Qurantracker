// Cleans a sidebar menu after it has been assembled for a role:
//  1. Items inside the "Teacher Dashboard" and "Parent Dashboard" groups are dropped when the same page is already
//     reachable from the rest of the menu (a principal sees both the admin groups and the teacher tools).
//  2. A page appears once. The first place it was added wins, so a page that exists in two groups is kept in the
//     earlier, more specific one. Pages with different query strings (for example ?role=teacher) are different pages.
//  3. A group inside another group is flattened into its parent.
//  4. Groups left empty are removed, and a group left with one page becomes a plain link, so there is no folder to
//     open for a single entry.
export const WRAPPER_GROUPS = ['Teacher Dashboard', 'Parent Dashboard'];

const isGroup = (item) => item && item.type === 'group';

export function tidyMenu(items) {
  const list = Array.isArray(items) ? items : [];

  // Pages reachable outside the wrapper groups
  const outside = new Set();
  list.forEach(item => {
    if (isGroup(item)) {
      if (!WRAPPER_GROUPS.includes(item.label)) (item.items || []).forEach(sub => sub.path && outside.add(sub.path));
    } else if (item && item.path) {
      outside.add(item.path);
    }
  });

  const seen = new Set();
  const take = (entry) => {
    if (!entry.path) return true;          // not a page (defensive)
    if (seen.has(entry.path)) return false;
    seen.add(entry.path);
    return true;
  };

  const out = [];
  list.forEach(item => {
    if (!item) return;
    if (!isGroup(item)) { if (take(item)) out.push(item); return; }

    const wrapper = WRAPPER_GROUPS.includes(item.label);
    const kept = [];
    (item.items || []).forEach(sub => {
      if (wrapper && sub.path && outside.has(sub.path)) return;
      // The sidebar cannot open a folder inside a folder, so a nested group (the teacher tools inside a principal's
      // "Teacher Dashboard") would show as a dead link. Its pages are listed directly instead.
      if (isGroup(sub)) {
        (sub.items || []).forEach(s => {
          if (wrapper && s.path && outside.has(s.path)) return;
          if (take(s)) kept.push(s);
        });
        return;
      }
      if (take(sub)) kept.push(sub);
    });

    if (kept.length === 0) return;
    if (kept.length === 1 && !isGroup(kept[0]) && !wrapper) {
      out.push({ path: kept[0].path, icon: item.icon, label: item.label, ...(kept[0].badge ? { badge: kept[0].badge } : {}) });
      return;
    }
    out.push({ ...item, items: kept });
  });
  return out;
}
