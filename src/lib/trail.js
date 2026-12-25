/**
 * Trail model: a lineage tree of page visits plus an append-only visit log.
 *
 *  node   = one article in the trail. `parentId` is the page you came from the
 *           first time you reached it (its lineage). Status 'open' = an open branch:
 *           stashed for later but not read yet.
 *  log    = every activation in time order (new page, revisit, jump, back...).
 *           Drives the time scrubber and recency encoding.
 *  links  = cross-links: when you reach an already-known page from somewhere else,
 *           the lineage stays put and a cross-link records the loop.
 *  history/hIndex = browser-style back/forward stack.
 */
import { titleKey, displayTitle } from './wiki.js';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const emptyTrail = (name = 'New trail') => ({
  id: uid(),
  name,
  created: Date.now(),
  updated: Date.now(),
  nodes: {},
  roots: [],
  log: [],
  links: [],
  history: [],
  hIndex: -1,
  activeId: null,
});

const makeNode = ({ id, title, parentId, via, status }) => ({
  id,
  title: displayTitle(title),
  aliases: [titleKey(title)],
  parentId: parentId || null,
  children: [],
  via: via || null,
  status,
  created: Date.now(),
  lastVisit: status === 'visited' ? Date.now() : null,
  visits: status === 'visited' ? 1 : 0,
  thumbnail: null,
  description: '',
  scroll: 0,
  read: 0,
  starred: false,
  note: '',
});

export const findByTitle = (trail, title) => {
  const k = titleKey(title);
  return Object.values(trail.nodes).find(n => n.aliases.includes(k) || titleKey(n.title) === k) || null;
};

/** Map of every known title key (incl. redirect aliases) -> node, for link annotation. */
export const titleIndex = (trail) => {
  const m = new Map();
  for (const n of Object.values(trail.nodes)) {
    m.set(titleKey(n.title), n);
    n.aliases.forEach(a => m.set(a, n));
  }
  return m;
};

export const lineage = (trail, id) => {
  const out = [];
  let cur = trail.nodes[id];
  const guard = new Set();
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? trail.nodes[cur.parentId] : null;
  }
  return out;
};

export const depthOf = (trail, id) => lineage(trail, id).length - 1;

export const descendants = (trail, id) => {
  const out = [];
  const stack = [...(trail.nodes[id]?.children || [])];
  while (stack.length) {
    const c = stack.pop();
    if (!trail.nodes[c]) continue;
    out.push(c);
    stack.push(...trail.nodes[c].children);
  }
  return out;
};

export const siblingsOf = (trail, id) => {
  const n = trail.nodes[id];
  if (!n) return [];
  return n.parentId ? trail.nodes[n.parentId].children : trail.roots;
};

/** Nearest open branch: search the active subtree first, then widen to each ancestor's subtree. */
export const nextOpenBranch = (trail, fromId) => {
  const open = (id) => trail.nodes[id]?.status === 'open';
  const bfs = (start, skip) => {
    const q = [start];
    while (q.length) {
      const id = q.shift();
      if (id !== start && id !== skip && open(id)) return id;
      const n = trail.nodes[id];
      if (n && id !== skip) q.push(...n.children);
    }
    return null;
  };
  if (!fromId) return Object.values(trail.nodes).find(n => n.status === 'open')?.id || null;
  let prev = null;
  const chain = lineage(trail, fromId).reverse();
  for (const anc of chain) {
    const found = bfs(anc.id, prev);
    if (found) return found;
    prev = anc.id;
  }
  for (const r of trail.roots) {
    const f = open(r) ? r : bfs(r, null);
    if (f) return f;
  }
  return null;
};

export const stats = (trail) => {
  const nodes = Object.values(trail.nodes);
  const visited = nodes.filter(n => n.status === 'visited');
  const open = nodes.filter(n => n.status === 'open');
  let maxDepth = 0;
  for (const n of visited) maxDepth = Math.max(maxDepth, depthOf(trail, n.id));
  const leaves = visited.filter(n => n.children.every(c => trail.nodes[c]?.status === 'open')).length;
  return {
    pages: visited.length,
    open: open.length,
    revisits: trail.log.filter(l => l.kind === 'revisit').length,
    maxDepth,
    branches: leaves,
    starred: nodes.filter(n => n.starred).length,
    // forks = pages where you branched off in more than one direction
    forks: nodes.filter(n => n.children.filter(c => trail.nodes[c]).length > 1).length,
  };
};

const pushHistory = (t, id) => {
  if (t.history[t.hIndex] === id) return t;
  const history = [...t.history.slice(0, t.hIndex + 1), id];
  return { ...t, history, hIndex: history.length - 1 };
};

const logIt = (t, id, kind, from) => ({ ...t, log: [...t.log, { id, kind, from: from || null, t: Date.now() }] });

const touch = (t, id) => {
  const n = t.nodes[id];
  return {
    ...t,
    nodes: {
      ...t.nodes,
      [id]: { ...n, status: 'visited', visits: n.visits + 1, lastVisit: Date.now() },
    },
  };
};

const attach = (t, node) => {
  const nodes = { ...t.nodes, [node.id]: node };
  let roots = t.roots;
  if (node.parentId && nodes[node.parentId]) {
    const p = nodes[node.parentId];
    nodes[node.parentId] = { ...p, children: [...p.children, node.id] };
  } else {
    node.parentId = null;
    roots = [...roots, node.id];
  }
  return { ...t, nodes, roots };
};

const addLink = (t, from, to) => {
  if (!from || from === to) return t;
  const n = t.nodes[to];
  if (n?.parentId === from) return t; // already the lineage edge
  if (t.links.some(l => l.from === from && l.to === to)) return t;
  return { ...t, links: [...t.links, { from, to, t: Date.now() }] };
};

const removeIds = (t, ids) => {
  const gone = new Set(ids);
  const nodes = {};
  for (const [id, n] of Object.entries(t.nodes)) {
    if (gone.has(id)) continue;
    nodes[id] = n.children.some(c => gone.has(c)) ? { ...n, children: n.children.filter(c => !gone.has(c)) } : n;
  }
  const history = t.history.filter(h => !gone.has(h));
  // Count surviving entries through the old cursor, not the new stack length.
  // Repeated visits to the same page must retain their exact occurrence.
  const hIndex = t.history.slice(0, t.hIndex + 1).filter(h => !gone.has(h)).length - 1;
  return {
    ...t,
    nodes,
    roots: t.roots.filter(r => !gone.has(r)),
    links: t.links.filter(l => !gone.has(l.from) && !gone.has(l.to)),
    log: t.log.filter(l => !gone.has(l.id)),
    history,
    hIndex,
  };
};

/**
 * Unless the person renamed it, a trail is named after the page it actually
 * started from (its first root, by canonical title), never a placeholder.
 */
const autoName = (t) => {
  if (t.named) return t;
  const first = t.nodes[t.roots[0]];
  const name = first ? first.title : 'New trail';
  return t.name === name ? t : { ...t, name };
};

export function trailReducer(t, a) {
  const next = reduce(t, a);
  return next === t ? t : autoName({ ...next, updated: Date.now() });
}

function reduce(t, a) {
  switch (a.type) {
    case 'LOAD': {
      const lt = a.trail;
      if (lt.named !== undefined) return lt;
      // Trails saved before auto-naming: keep a name only if someone chose it
      const first = lt.nodes[lt.roots[0]];
      const chosen = lt.name && lt.name !== 'Untitled trail' && lt.name !== 'New trail' && (!first || lt.name !== first.title) && lt.name.toLowerCase() !== first?.aliases?.[0];
      return { ...lt, named: !!chosen && lt.name !== 'Shared trail' && !/^wikipedia$/i.test(lt.name) };
    }

    case 'RENAME':
      return { ...t, name: a.name, named: true };

    /** Navigate to a title from the active page (or as a new root). */
    case 'VISIT': {
      const from = a.asRoot ? null : t.activeId;
      const existing = findByTitle(t, a.title);
      if (existing && existing.id === t.activeId) return t;
      if (existing) {
        const wasOpen = existing.status === 'open';
        let n = touch(t, existing.id);
        n = logIt(n, existing.id, wasOpen ? 'new' : 'revisit', from);
        if (!wasOpen) n = addLink(n, from, existing.id);
        if (wasOpen && a.via && !existing.via) n.nodes[existing.id] = { ...n.nodes[existing.id], via: a.via };
        return pushHistory({ ...n, activeId: existing.id }, existing.id);
      }
      const node = makeNode({ id: a.id || uid(), title: a.title, parentId: from, via: a.via, status: 'visited' });
      let n = attach(t, node);
      n = logIt(n, node.id, 'new', from);
      return pushHistory({ ...n, activeId: node.id }, node.id);
    }

    /** Stash a link as an open branch under the active page without leaving it. */
    case 'STASH': {
      if (findByTitle(t, a.title)) return t;
      const parentId = a.parentId ?? t.activeId;
      const node = makeNode({ id: a.id || uid(), title: a.title, parentId, via: a.via, status: 'open' });
      return attach(t, node);
    }

    /** Jump to a node already in the trail (map, outline, palette, keyboard). */
    case 'ACTIVATE': {
      if (!t.nodes[a.id] || t.activeId === a.id) return t;
      const wasOpen = t.nodes[a.id].status === 'open';
      let n = touch(t, a.id);
      n = logIt(n, a.id, wasOpen ? 'new' : 'jump', t.activeId);
      return pushHistory({ ...n, activeId: a.id }, a.id);
    }

    case 'BACK':
    case 'FORWARD': {
      const hIndex = t.hIndex + (a.type === 'BACK' ? -1 : 1);
      const id = t.history[hIndex];
      if (!id || !t.nodes[id]) return t;
      let n = touch(t, id);
      n = logIt(n, id, 'history', t.activeId);
      return { ...n, hIndex, activeId: id };
    }

    /** After the article loads: canonical title, redirect aliases, merge duplicates. */
    case 'RESOLVE': {
      const node = t.nodes[a.id];
      if (!node) return t;
      const canonical = displayTitle(a.title || node.title);
      const dup = Object.values(t.nodes).find(o => o.id !== a.id && (titleKey(o.title) === titleKey(canonical) || o.aliases.includes(titleKey(canonical))));
      if (dup && node.children.length === 0) {
        // The link was a redirect to a page we already know: fold this node into it.
        const parent = node.parentId;
        let n = removeIds(t, [a.id]);
        n.nodes[dup.id] = {
          ...n.nodes[dup.id],
          aliases: Array.from(new Set([...dup.aliases, ...node.aliases])),
          status: 'visited',
          visits: dup.visits + 1,
          lastVisit: Date.now(),
        };
        n = addLink(n, parent, dup.id);
        n = logIt(n, dup.id, 'revisit', parent);
        n = pushHistory({ ...n, activeId: dup.id }, dup.id);
        return n;
      }
      return {
        ...t,
        nodes: {
          ...t.nodes,
          [a.id]: {
            ...node,
            title: canonical,
            aliases: Array.from(new Set([...node.aliases, titleKey(canonical)])),
            thumbnail: a.thumbnail ?? node.thumbnail,
            description: a.description || node.description,
            disambiguation: !!a.isDisambiguation,
            error: a.error || null,
          },
        },
      };
    }

    case 'PATCH': {
      const node = t.nodes[a.id];
      if (!node) return t;
      return { ...t, nodes: { ...t.nodes, [a.id]: { ...node, ...a.patch } } };
    }

    case 'PRUNE': {
      const node = t.nodes[a.id];
      if (!node) return t;
      const ids = [a.id, ...descendants(t, a.id)];
      let n = removeIds(t, ids);
      if (ids.includes(t.activeId)) {
        const fallback = node.parentId || n.roots[0] || null;
        n = { ...n, activeId: fallback };
        if (fallback) n = pushHistory(n, fallback);
      }
      return n;
    }

    /** Re-parent: make a node the start of its own root lineage. */
    case 'DETACH': {
      const node = t.nodes[a.id];
      if (!node || !node.parentId) return t;
      const p = t.nodes[node.parentId];
      return {
        ...t,
        roots: [...t.roots, a.id],
        nodes: {
          ...t.nodes,
          [p.id]: { ...p, children: p.children.filter(c => c !== a.id) },
          [a.id]: { ...node, parentId: null },
        },
      };
    }

    default:
      return t;
  }
}

/* ---------------- Persistence ---------------- */

const INDEX_KEY = 'wikinav.trails.v2';
const TRAIL_KEY = (id) => `wikinav.trail.${id}`;
const CURRENT_KEY = 'wikinav.current.v2';

export const listTrails = () => {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY)) || []; } catch { return []; }
};

export const loadTrail = (id) => {
  try { return JSON.parse(localStorage.getItem(TRAIL_KEY(id))); } catch { return null; }
};

export const saveTrail = (trail) => {
  if (!trail) return;
  try {
    if (Object.keys(trail.nodes).length === 0) {
      // A blank trail is not listed in recents. Remove only its own old saved
      // snapshot (e.g. after pruning the final root), and remember the reset.
      localStorage.removeItem(TRAIL_KEY(trail.id));
      const idx = listTrails();
      if (idx.some(x => x.id === trail.id)) {
        localStorage.setItem(INDEX_KEY, JSON.stringify(idx.filter(x => x.id !== trail.id)));
      }
      localStorage.removeItem(CURRENT_KEY);
      return;
    }
    localStorage.setItem(TRAIL_KEY(trail.id), JSON.stringify(trail));
    const s = stats(trail);
    const idx = listTrails().filter(x => x.id !== trail.id);
    idx.unshift({ id: trail.id, name: trail.name, updated: trail.updated, pages: s.pages, open: s.open });
    localStorage.setItem(INDEX_KEY, JSON.stringify(idx.slice(0, 50)));
    localStorage.setItem(CURRENT_KEY, trail.id);
  } catch (e) {
    console.warn('Could not save trail', e);
  }
};

export const deleteTrail = (id) => {
  localStorage.removeItem(TRAIL_KEY(id));
  localStorage.setItem(INDEX_KEY, JSON.stringify(listTrails().filter(x => x.id !== id)));
  if (currentTrailId() === id) localStorage.removeItem(CURRENT_KEY);
};

export const currentTrailId = () => localStorage.getItem(CURRENT_KEY);

/* ---------------- Sharing / export ---------------- */

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** Compact form: [name, [[title, parentIndex, open?, viaText, starred?], ...], activeIndex] */
export const compact = (trail) => {
  const order = [];
  const walk = (id) => { order.push(id); trail.nodes[id].children.forEach(walk); };
  trail.roots.forEach(walk);
  const pos = new Map(order.map((id, i) => [id, i]));
  const rows = order.map(id => {
    const n = trail.nodes[id];
    const row = [n.title, n.parentId ? pos.get(n.parentId) : -1, n.status === 'open' ? 1 : 0, (n.via?.text || '').slice(0, 40), n.starred ? 1 : 0];
    while (row.length > 2 && !row[row.length - 1]) row.pop(); // trim empty trailing fields
    return row;
  });
  // Auto-named trails send no name: the receiver derives it from the first page
  return [trail.named ? trail.name : '', rows, pos.get(trail.activeId) ?? 0];
};

export const expand = ([name, rows, active]) => {
  let t = emptyTrail(name);
  t.named = !!name && name !== 'Shared trail' && name !== rows[0]?.[0];
  const ids = rows.map(() => uid());
  rows.forEach(([title, parent, open, viaText, starred], i) => {
    const node = makeNode({
      id: ids[i], title, parentId: parent >= 0 ? ids[parent] : null,
      via: viaText ? { text: viaText, kind: 'link' } : null,
      status: open ? 'open' : 'visited',
    });
    node.starred = !!starred;
    t = attach(t, node);
  });
  const activeId = ids[active] || ids[0] || null;
  t.activeId = activeId;
  t.history = activeId ? [activeId] : [];
  t.hIndex = t.history.length - 1;
  t.log = activeId ? [{ id: activeId, kind: 'new', from: null, t: Date.now() }] : [];
  return t;
};

/**
 * Short link: store the compact trail with the site's share function and get /t/<id>.
 * Falls back to a self-contained ?z= link when the function isn't reachable (local dev, offline).
 */
export const shortShareUrl = async (trail, origin) => {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch('/api/share', { method: 'POST', body: JSON.stringify(compact(trail)), headers: { 'content-type': 'application/json' }, signal: ctl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const { id } = await res.json();
      if (/^[a-z0-9]{6,16}$/.test(id)) return `${origin}/t/${id}`;
    }
  } catch { /* fall through */ }
  return `${origin}/?${await encodeShare(trail)}`;
};

export const loadShortShare = async (id) => {
  const res = await fetch(`/api/share/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('not found');
  return expand(await res.json());
};

export const encodeShare = async (trail) => {
  const bytes = new TextEncoder().encode(JSON.stringify(compact(trail)));
  if (typeof CompressionStream !== 'undefined') {
    return `z=${b64url(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
  }
  return `j=${b64url(bytes)}`;
};

/** Accepts new (?z= / ?j=) links and the legacy ?t= format from the original WikiNav. */
export const decodeShare = async (params) => {
  if (params.get('z')) {
    const raw = await pipe(unb64url(params.get('z')), new DecompressionStream('deflate-raw'));
    return expand(JSON.parse(new TextDecoder().decode(raw)));
  }
  if (params.get('j')) return expand(JSON.parse(new TextDecoder().decode(unb64url(params.get('j')))));
  if (params.get('t')) {
    const legacy = JSON.parse(decodeURIComponent(escape(atob(params.get('t')))));
    const idx = new Map(legacy.nodes.map((n, i) => [n.id, i]));
    const parent = new Map();
    legacy.nodes.forEach((n, i) => (n.children || []).forEach(c => parent.set(c, i)));
    // order parents before children
    const rows = [];
    const placed = new Map();
    const place = (n) => {
      if (placed.has(n.id)) return placed.get(n.id);
      const p = parent.has(n.id) ? place(legacy.nodes[parent.get(n.id)]) : -1;
      rows.push([n.title, p, 0, '', 0]);
      placed.set(n.id, rows.length - 1);
      return rows.length - 1;
    };
    legacy.nodes.forEach(place);
    const act = legacy.activeId && idx.has(legacy.activeId) ? placed.get(legacy.activeId) : 0;
    return expand(['Shared trail', rows, act]);
  }
  return null;
};

export const toMarkdown = (trail) => {
  const lines = [`# ${trail.name}`, ''];
  const walk = (id, d) => {
    const n = trail.nodes[id];
    const mark = n.status === 'open' ? ' _(open branch)_' : '';
    const star = n.starred ? ' ★' : '';
    const via = n.via?.text && n.via.kind === 'link' ? ` — via “${n.via.text}”` : '';
    lines.push(`${'  '.repeat(d)}- [${n.title}](https://en.wikipedia.org/wiki/${encodeURIComponent(n.title.replace(/ /g, '_'))})${star}${mark}${via}${n.note ? `\n${'  '.repeat(d + 1)}> ${n.note}` : ''}`);
    n.children.forEach(c => walk(c, d + 1));
  };
  trail.roots.forEach(r => walk(r, 0));
  return lines.join('\n');
};
