/**
 * Visitor link heat: records which links people follow (anonymously) and loads
 * per-page counts for the heatmap. Talks to the /api/hops Netlify function; when
 * that isn't configured (or doesn't exist, as in `vite dev`) everything is a no-op.
 */
import { titleKey } from './wiki';

let status = null; // Promise<boolean>
export const heatEnabled = () => {
  if (!status) {
    status = fetch('/api/hops')
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((j) => !!j.enabled)
      .catch(() => false);
  }
  return status;
};

// Random per tab, never persisted beyond it: lets one visit's path be rebuilt, nothing more.
const session = () => {
  try {
    let s = sessionStorage.getItem('wikinav.hopSession');
    if (!s) {
      s = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');
      sessionStorage.setItem('wikinav.hopSession', s);
    }
    return s;
  } catch { return null; }
};

/** Once per tab: count the visit (the server adds an approximate location; no IP is kept). */
export const recordVisit = async () => {
  try {
    if (sessionStorage.getItem('wikinav.visitSent')) return;
    if (!(await heatEnabled())) return;
    const s = session();
    if (!s) return;
    sessionStorage.setItem('wikinav.visitSent', '1');
    fetch('/api/hops', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ s, visit: true }) }).catch(() => {});
  } catch { /* storage blocked: skip */ }
};

const recent = new Map(); // de-dupe double clicks / quick back-and-forth
export const recordHop = async (from, to) => {
  if (!from || !to || titleKey(from) === titleKey(to)) return;
  const k = `${titleKey(from)}\u0000${titleKey(to)}`;
  if (Date.now() - (recent.get(k) || 0) < 30_000) return;
  recent.set(k, Date.now());
  if (!(await heatEnabled())) return;
  const s = session();
  if (!s) return;
  heatCache.delete(titleKey(from));
  fetch('/api/hops', {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ s, from, to }),
  }).catch(() => {});
};

const heatCache = new Map();
/** { [titleKey(to)]: count } for links followed from this page. */
export const fetchHeat = (from) => {
  const key = titleKey(from);
  if (!heatCache.has(key)) {
    heatCache.set(key, fetch(`/api/hops?from=${encodeURIComponent(from)}`)
      .then((r) => (r.ok ? r.json() : { heat: {} }))
      .then((j) => j.heat || {})
      .catch(() => { heatCache.delete(key); return {}; }));
  }
  return heatCache.get(key);
};
