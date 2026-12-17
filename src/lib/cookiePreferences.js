// A failed preference write must not revive an older grant in this tab.
let blocked = false;
export function measurementBlocked() { return blocked; }
export function saveBrowserChoices(entries) {
  blocked = true;
  try { blocked = !persistChoices(window.localStorage, entries); } catch { /* No storage access. */ }
  return !blocked;
}

// Remove only known, script-readable measurement cookies. Never clear origin storage.
export function clearOptionalCookies(doc, hostname, analytics, marketing) {
  try {
    for (const item of (doc.cookie || '').split(';')) {
      const name = item.split('=')[0].trim();
      const ga = /^(?:_ga(?:_[\w-]+)?|_gid|_gat(?:_[\w-]+)?)$/.test(name);
      const ads = /^(?:_gcl_[\w-]+|_gac_[\w-]+|_ttp|_tt_enable_cookie|ttcsid(?:_[\w-]+)?)$/.test(name);
      if (!(ga && !analytics) && !(ads && !marketing)) continue;
      const domains = ['', ';Domain=' + hostname];
      if (hostname === 'www.mybizctrl.site') domains.push(';Domain=mybizctrl.site');
      for (const domain of domains) {
        doc.cookie = name + '=;Max-Age=0;Path=/' + domain + ';SameSite=Lax;Secure';
      }
    }
  } catch { /* Cookie access may be blocked independently of storage. */ }
}

export function persistChoices(storage, entries) {
  // Apply withdrawals before grants, and fail closed on partial writes.
  try {
    for (const value of ['denied', 'granted']) {
      for (const [key, next] of entries) {
        if (next === value) storage.setItem(key, value);
      }
    }
    if (entries.every(([key, value]) => storage.getItem(key) === value)) return true;
  } catch { /* Fall through to best-effort withdrawal. */ }
  for (const [key] of entries) {
    try { storage.removeItem(key); } catch { /* Storage blocked. */ }
    try { storage.setItem(key, 'denied'); } catch { /* Storage blocked. */ }
  }
  return false;
}
