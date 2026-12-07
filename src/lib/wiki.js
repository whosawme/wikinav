/**
 * Wikipedia access layer for the trail-based navigator.
 * One parse request per article (canonical title, redirect + disambiguation info),
 * REST summaries for hover previews, opensearch for the command palette.
 */

const API = 'https://en.wikipedia.org/w/api.php';
const REST = 'https://en.wikipedia.org/api/rest_v1';

class Lru {
  constructor(max = 60) { this.max = max; this.map = new Map(); }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k); this.map.set(k, v);
    return v;
  }
  set(k, v) {
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
}

const articleCache = new Lru(60);
const summaryCache = new Lru(300);
const searchCache = new Lru(60);

/** Canonical key used to dedupe titles: "Machine_learning" == "machine learning". */
export const titleKey = (title = '') =>
  decodeURIComponent(String(title)).replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

export const displayTitle = (title = '') => {
  let t = String(title);
  try { t = decodeURIComponent(t); } catch { /* keep raw */ }
  return t.replace(/_/g, ' ').trim();
};

export const wikiUrl = (title) => `https://en.wikipedia.org/wiki/${encodeURIComponent(displayTitle(title).replace(/ /g, '_'))}`;

/** Extract an article title from an internal href ("/wiki/Foo#Bar") or full URL. Returns null for non-articles. */
export const titleFromHref = (href) => {
  if (!href) return null;
  let path = href;
  try {
    if (/^https?:/i.test(href)) {
      const u = new URL(href);
      if (!u.hostname.endsWith('wikipedia.org')) return null;
      path = u.pathname;
    }
  } catch { return null; }
  const m = path.match(/^\/wiki\/([^#?]+)/);
  if (!m) return null;
  const title = displayTitle(m[1]);
  // Skip namespaces (File:, Category:, Help:, Special:, Wikipedia:, Talk: ...)
  // Wikipedia's front page is a portal, not a place in your trail
  if (/^main page$/i.test(title)) return null;
  if (/^(file|image|category|help|special|wikipedia|talk|portal|template|user|draft|module|mediawiki|book|timedtext)( talk)?:/i.test(title)) return null;
  return title;
};

const json = async (url, signal) => {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/**
 * Fetch an article. Follows redirects and reports the canonical title.
 * @returns {Promise<{title, html, isDisambiguation, redirectedFrom, description}>}
 */
const inflight = new Map();

/** Peek at already-fetched data without a request. */
export const peekArticle = (title) => articleCache.get(titleKey(title));
export const peekSummary = (title) => summaryCache.get(titleKey(title));

/** Warm the cache in the background (hover previews, next open branch). */
export const prefetchArticle = (title) => {
  if (articleCache.get(titleKey(title))) return;
  fetchArticle(title).catch(() => {});
};

export const fetchArticle = (title, signal) => {
  const key = titleKey(title);
  const hit = articleCache.get(key);
  if (hit) return Promise.resolve(hit);
  // Share one network request between concurrent callers (prefetch + navigation)
  if (!inflight.has(key)) {
    const p = loadArticle(title).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  const p = inflight.get(key);
  if (!signal) return p;
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    p.then(resolve, reject);
  });
};

const loadArticle = async (title) => {
  const key = titleKey(title);
  const url = `${API}?action=parse&format=json&formatversion=2&origin=*&redirects=1&prop=text|displaytitle|properties&disableeditsection=1&page=${encodeURIComponent(displayTitle(title))}`;
  const data = await json(url);
  if (data.error) throw new Error(data.error.info || 'Article not found');
  const p = data.parse;
  const props = p.properties || {};
  const article = {
    title: p.title,
    html: p.text,
    isDisambiguation: Object.prototype.hasOwnProperty.call(props, 'disambiguation'),
    redirectedFrom: p.redirects?.[0]?.from || null,
    description: props['wikibase-shortdesc'] || '',
  };
  articleCache.set(key, article);
  articleCache.set(titleKey(article.title), article);
  return article;
};

/** Short summary + thumbnail for hover previews and node cards. */
export const fetchSummary = async (title, signal) => {
  const key = titleKey(title);
  const hit = summaryCache.get(key);
  if (hit) return hit;
  try {
    const d = await json(`${REST}/page/summary/${encodeURIComponent(displayTitle(title).replace(/ /g, '_'))}?redirect=true`, signal);
    const s = {
      title: d.title,
      description: d.description || '',
      extract: d.extract || '',
      thumbnail: d.thumbnail?.source || null,
      type: d.type,
    };
    summaryCache.set(key, s);
    return s;
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    const s = { title: displayTitle(title), description: '', extract: '', thumbnail: null };
    summaryCache.set(key, s);
    return s;
  }
};

export const searchTitles = async (query, signal) => {
  const q = query.trim();
  if (!q) return [];
  const hit = searchCache.get(q.toLowerCase());
  if (hit) return hit;
  const [, titles = [], descs = []] = await json(
    `${API}?action=opensearch&format=json&origin=*&limit=8&namespace=0&search=${encodeURIComponent(q)}`, signal);
  const out = titles.map((t, i) => ({ title: t, description: descs[i] || '' }));
  searchCache.set(q.toLowerCase(), out);
  return out;
};

export const randomTitle = async () => {
  const d = await json(`${API}?action=query&format=json&origin=*&list=random&rnnamespace=0&rnlimit=1`);
  return d.query.random[0].title;
};
