import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Search, Map as MapIcon, HelpCircle, Share2, ChevronDown, Plus, Trash2, Pencil, Link2,
  FileText, Download, Upload, GitBranch, GitFork, X, Lightbulb, CornerLeftUp, Star, Scissors, Sprout, ExternalLink, BookOpen, Layers, Shuffle, Play, Maximize, ListTree,
} from 'lucide-react';
import {
  trailReducer, emptyTrail, loadTrail, saveTrail, listTrails, deleteTrail, currentTrailId, titleIndex, lineage,
  stats, nextOpenBranch, siblingsOf, descendants, findByTitle, uid, decodeShare, toMarkdown, shortShareUrl, loadShortShare,
} from './lib/trail';
import { fetchArticle, fetchSummary, randomTitle, wikiUrl, prefetchArticle, peekSummary } from './lib/wiki';
import { loadPageData, parseSeeAlsoLinks } from './services/wikipediaApi';
import Reader from './components/Reader';
import MapPane from './components/MapPane';
import LineageRail from './components/LineageRail';
import CommandPalette from './components/CommandPalette';
import { Menu, Toast, HelpSheet, Landing, MOD } from './components/Overlays';
import RabbitHoleShelf from './components/RabbitHoleShelf';
import { recordVisit } from './lib/heat';
import PWAInstallPrompt from './components/PWAInstallPrompt';

const initTrail = () => {
  const id = currentTrailId();
  const t = id && loadTrail(id);
  return t ? trailReducer(emptyTrail(), { type: 'LOAD', trail: t }) : emptyTrail();
};

const useIsMobile = () => {
  const q = '(max-width: 820px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return m;
};

const download = (name, text, type) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

export default function App() {
  const [trail, dispatch] = useReducer(trailReducer, null, initTrail);
  const [article, setArticle] = useState({ id: null, data: null, error: null, loading: false });
  const [reloadKey, setReloadKey] = useState(0);
  const [mapOpen, setMapOpen] = useState(() => localStorage.getItem('wikinav.mapOpen') !== '0');
  const [view, setView] = useState(() => localStorage.getItem('wikinav.view') || 'map');
  const [leftW, setLeftW] = useState(() => +localStorage.getItem('wikinav.leftW') || 400);
  const [palette, setPalette] = useState(null);
  const [help, setHelp] = useState(false);
  const [menu, setMenu] = useState(null);
  const [toast, setToast] = useState(null);
  const [scrub, setScrub] = useState(null);
  const [rabbit, setRabbit] = useState(false);
  const [recents, setRecents] = useState(listTrails);
  const [mobileTab, setMobileTab] = useState('read');
  const [renaming, setRenaming] = useState(false);
  const [hoverId, setHoverId] = useState(null);
  const [lead, setLead] = useState(null);
  const actionHandled = useRef(false);
  const [coach, setCoach] = useState(() => !localStorage.getItem('wikinav.coach.v1'));
  const isMobile = useIsMobile();
  const fileRef = useRef(null);
  const trailRef = useRef(trail);
  trailRef.current = trail;

  const active = trail.nodes[trail.activeId] || null;
  const hasTrail = Object.keys(trail.nodes).length > 0;

  // Title index only changes when titles/status/lineage change, not on scroll saves
  const indexSig = Object.values(trail.nodes).map((n) => `${n.id}${n.status}${n.parentId}${n.visits}${n.aliases.length}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const index = useMemo(() => titleIndex(trail), [indexSig]);
  const st = useMemo(() => stats(trail), [trail]);

  // ---------- persistence ----------
  useEffect(() => { localStorage.setItem('wikinav.mapOpen', mapOpen ? '1' : '0'); }, [mapOpen]);
  useEffect(() => { localStorage.setItem('wikinav.view', view); }, [view]);
  useEffect(() => {
    const t = setTimeout(() => { saveTrail(trail); setRecents(listTrails()); }, 400);
    return () => clearTimeout(t);
  }, [trail]);
  // Flush pending debounced edits on reload or navigation away.
  useEffect(() => {
    const flushTrail = () => saveTrail(trailRef.current);
    window.addEventListener('pagehide', flushTrail);
    return () => window.removeEventListener('pagehide', flushTrail);
  }, []);

  // Anonymous visit count (approximate location added server-side; see lib/heat.js)
  useEffect(() => { recordVisit(); }, []);

  // ---------- shared links (?z= new, ?t= legacy) ----------
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const short = window.location.pathname.match(/^\/t\/([a-z0-9]{6,16})\/?$/);
    if (!short && !params.get('z') && !params.get('j') && !params.get('t')) return;
    (short ? loadShortShare(short[1]) : decodeShare(params)).then((t) => {
      if (!t) return;
      dispatch({ type: 'LOAD', trail: t });
      setToast({ text: `Opened shared trail “${t.name || t.nodes[t.roots[0]]?.title}” (${Object.keys(t.nodes).length} pages). It’s saved as your own copy.` });
    }).catch(() => setToast({ text: 'That share link could not be read.' }))
      .finally(() => window.history.replaceState(null, '', '/'));
  }, []);

  // ---------- article loading follows the active node ----------
  useEffect(() => {
    if (!active) return;
    const id = active.id;
    const ctl = new AbortController();
    setArticle((a) => ({ id, data: a.id === id ? a.data : null, error: null, loading: true }));
    // Show the lead (often already cached from a hover preview) while the full article loads
    setLead(peekSummary(active.title) ? { id, s: peekSummary(active.title) } : null);
    fetchSummary(active.title).then((s) => {
      if (ctl.signal.aborted) return;
      setLead({ id, s });
      if (s.thumbnail || s.description) dispatch({ type: 'PATCH', id, patch: { thumbnail: s.thumbnail, ...(s.description ? { description: s.description } : {}) } });
    }).catch(() => {});
    let warm = 0;
    fetchArticle(active.title, ctl.signal)
      .then((data) => {
        if (ctl.signal.aborted) return;
        setArticle({ id, data, error: null, loading: false });
        dispatch({ type: 'RESOLVE', id, title: data.title, description: data.description, isDisambiguation: data.isDisambiguation });
        // Warm the next open branch so "N" feels instant
        warm = setTimeout(() => {
          const t = trailRef.current;
          const nxt = nextOpenBranch(t, t.activeId);
          if (nxt && t.nodes[nxt]) prefetchArticle(t.nodes[nxt].title);
        }, 1200);
      })
      .catch((e) => {
        if (e.name === 'AbortError') return;
        setArticle({ id, data: null, error: e.message, loading: false });
      });
    document.title = `${active.title} · WikiNav`;
    return () => { ctl.abort(); clearTimeout(warm); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trail.activeId, reloadKey]);

  // ---------- browser back button / swipe = trail back ----------
  useEffect(() => {
    if (!hasTrail) return;
    if (!window.history.state?.wn) window.history.pushState({ wn: 1 }, '');
    const onPop = () => {
      if (trailRef.current.hIndex > 0) {
        dispatch({ type: 'BACK' });
        window.history.pushState({ wn: 1 }, '');
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [hasTrail]);

  const closeToast = useCallback(() => setToast(null), []);
  const dismissCoach = useCallback(() => { setCoach(false); localStorage.setItem('wikinav.coach.v1', '1'); }, []);

  // ---------- navigation verbs ----------
  const activate = useCallback((id) => {
    dispatch({ type: 'ACTIVATE', id });
    setScrub(null);
    if (isMobile) setMobileTab('read');
  }, [isMobile]);

  const stash = useCallback((title, via) => {
    const t = trailRef.current;
    const existing = findByTitle(t, title);
    if (existing) {
      setToast({ text: `“${existing.title}” is already in your trail${existing.status === 'open' ? ' as an open branch' : ''}.`, action: { label: 'Jump', run: () => activate(existing.id) } });
      return;
    }
    const id = uid();
    dispatch({ type: 'STASH', id, title, via });
    const open = Object.values(t.nodes).filter((n) => n.status === 'open').length + 1;
    setToast({ text: `Branch saved: “${title}” · ${open} open. Press N to take it.`, action: { label: 'Undo', run: () => dispatch({ type: 'PRUNE', id }) } });
  }, [activate]);

  const go = useCallback((title, via, opts = {}) => {
    if (opts.stash) { stash(title, via); return; }
    dispatch({ type: 'VISIT', id: uid(), title, via, asRoot: opts.asRoot || !trailRef.current.activeId });
    setScrub(null);
    if (isMobile) setMobileTab('read');
  }, [stash, isMobile]);

  const openTitle = useCallback((title, mods = {}) => {
    go(title, { kind: 'search', text: '' }, mods);
  }, [go]);

  const goNextOpen = useCallback(() => {
    const id = nextOpenBranch(trailRef.current, trailRef.current.activeId);
    if (id) activate(id);
    else setToast({ text: 'No open branches. Shift‑click links to save some for later.' });
  }, [activate]);

  const newTrail = useCallback(() => {
    saveTrail(trailRef.current);
    const next = emptyTrail();
    saveTrail(next);
    dispatch({ type: 'LOAD', trail: next });
    setArticle({ id: null, data: null, error: null, loading: false });
    setScrub(null);
    setRecents(listTrails());
  }, []);

  const openTrail = useCallback((id) => {
    saveTrail(trailRef.current);
    const t = loadTrail(id);
    if (t) { dispatch({ type: 'LOAD', trail: t }); setScrub(null); }
  }, []);

  const removeTrail = useCallback(() => {
    const t = trailRef.current;
    const snapshot = t;
    deleteTrail(t.id);
    const rest = listTrails();
    dispatch({ type: 'LOAD', trail: (rest[0] && loadTrail(rest[0].id)) || emptyTrail() });
    setRecents(listTrails());
    setToast({ text: `Deleted “${snapshot.name}”.`, action: { label: 'Undo', run: () => { dispatch({ type: 'LOAD', trail: snapshot }); } } });
  }, []);

  const prune = useCallback((id) => {
    const t = trailRef.current;
    const n = t.nodes[id];
    if (!n) return;
    const count = 1 + descendants(t, id).length;
    dispatch({ type: 'PRUNE', id });
    setToast({ text: `Pruned “${n.title}”${count > 1 ? ` and ${count - 1} page${count > 2 ? 's' : ''} below it` : ''}.`, action: { label: 'Undo', run: () => dispatch({ type: 'LOAD', trail: t }) } });
  }, []);

  const share = useCallback(async () => {
    const url = await shortShareUrl(trailRef.current, window.location.origin);
    try { await navigator.clipboard.writeText(url); setToast({ text: 'Share link copied. Anyone opening it gets their own copy of this trail.' }); }
    catch { window.prompt('Copy this link', url); }
  }, []);

  const copyMarkdown = useCallback(async () => {
    try { await navigator.clipboard.writeText(toMarkdown(trailRef.current)); setToast({ text: 'Trail copied as a Markdown outline.' }); }
    catch { download(`${trailRef.current.name}.md`, toMarkdown(trailRef.current), 'text/markdown'); }
  }, []);

  const exportJson = useCallback(() => {
    download(`${trailRef.current.name.replace(/[^\w -]/g, '')}.wikinav.json`, JSON.stringify(trailRef.current, null, 1), 'application/json');
  }, []);

  const importJson = (file) => {
    file.text().then((txt) => {
      const t = JSON.parse(txt);
      if (!t.nodes || !t.roots) throw new Error('bad file');
      dispatch({ type: 'LOAD', trail: { ...t, id: uid() } });
      setToast({ text: `Imported “${t.name}”.` });
    }).catch(() => setToast({ text: 'That file is not a WikiNav trail.' }));
  };

  const surprise = useCallback(async () => {
    try { go(await randomTitle(), { kind: 'search', text: '' }, { asRoot: !trailRef.current.activeId }); }
    catch { setToast({ text: 'Could not reach Wikipedia.' }); }
  }, [go]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => (p ? null : { initial: '' })); return; }
      if (typing || palette || help) return;
      const t = trailRef.current;
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); dispatch({ type: 'BACK' }); return; }
      if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); dispatch({ type: 'FORWARD' }); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const cur = t.nodes[t.activeId];
      const k = e.key;
      if (k === '/') { e.preventDefault(); setPalette({ initial: '' }); }
      else if (k === '?') setHelp(true);
      else if (k === 'm') setMapOpen((v) => !v);
      else if (k === 'o') { setMapOpen(true); setView((v) => (v === 'map' ? 'outline' : 'map')); }
      else if (k === 'f') { setMapOpen(true); setView('map'); setTimeout(() => window.dispatchEvent(new Event('wn:fit')), 30); }
      else if (k === 't') { setMapOpen(true); setView('map'); setTimeout(() => window.dispatchEvent(new Event('wn:replay')), 30); }
      else if (k === 'n') goNextOpen();
      else if (!cur) return;
      else if (k === 'u' && cur.parentId) activate(cur.parentId);
      else if (k === 's') dispatch({ type: 'PATCH', id: cur.id, patch: { starred: !cur.starred } });
      else if (k === 'd' && cur.children.length) {
        const kids = cur.children.map((c) => t.nodes[c]).filter(Boolean).sort((a, b) => (b.lastVisit || 0) - (a.lastVisit || 0));
        activate(kids[0].id);
      } else if (k === ',' || k === '.') {
        const sib = siblingsOf(t, cur.id);
        const i = sib.indexOf(cur.id);
        const j = i + (k === '.' ? 1 : -1);
        if (sib[j]) activate(sib[j]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [palette, help, activate, goNextOpen]);

  // ---------- resizer ----------
  const startResize = (e) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = leftW;
    const el = e.currentTarget;
    el.classList.add('is-drag');
    const move = (ev) => setLeftW(Math.max(260, Math.min(window.innerWidth - 420, w0 + ev.clientX - x0)));
    const up = () => {
      el.classList.remove('is-drag');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLeftW((w) => { localStorage.setItem('wikinav.leftW', String(w)); return w; });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---------- open-branch queue (nearest first) ----------
  const queue = useMemo(() => {
    if (menu?.type !== 'queue') return [];
    const here = trail.activeId ? lineage(trail, trail.activeId).map((x) => x.id) : [];
    return Object.values(trail.nodes).filter((n) => n.status === 'open').map((n) => {
      const path = lineage(trail, n.id).map((x) => x.id);
      let common = 0;
      while (common < path.length && common < here.length && path[common] === here[common]) common++;
      const dist = here.length ? (here.length - common) + (path.length - common) : null;
      return { n, parent: n.parentId ? trail.nodes[n.parentId] : null, dist: common ? dist : null, sort: common ? dist : 999 };
    }).sort((a, b) => a.sort - b.sort || a.n.created - b.n.created);
  }, [menu, trail]);

  const openQueue = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setToast(null);
    const fromTop = r.top < window.innerHeight / 2;
    setMenu({ type: 'queue', x: r.left + r.width / 2 - 170, y: fromTop ? r.bottom + 6 : r.top, up: !fromTop });
  };

  useEffect(() => {
    if (actionHandled.current) return;
    actionHandled.current = true;
    const a = new URLSearchParams(window.location.search).get('action');
    if (!a) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (a === 'new') newTrail();
    if (a === 'random') { newTrail(); setTimeout(surprise, 0); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- palette actions ----------
  const actions = useMemo(() => [
    { label: 'Next open branch', kbd: 'N', icon: <GitBranch size={14} />, run: goNextOpen },
    { label: 'Up to the page I came from', kbd: 'U', icon: <CornerLeftUp size={14} />, run: () => active?.parentId && activate(active.parentId) },
    { label: mapOpen ? 'Hide map' : 'Show map', kbd: 'M', icon: <MapIcon size={14} />, run: () => setMapOpen((v) => !v) },
    { label: 'Switch map / outline', kbd: 'O', icon: <ListTree size={14} />, run: () => { setMapOpen(true); setView((v) => (v === 'map' ? 'outline' : 'map')); } },
    { label: 'Fit whole trail', kbd: 'F', icon: <Maximize size={14} />, run: () => { setMapOpen(true); setView('map'); setTimeout(() => window.dispatchEvent(new Event('wn:fit')), 30); } },
    { label: 'Replay this trail', kbd: 'T', icon: <Play size={14} />, run: () => { setMapOpen(true); setView('map'); setTimeout(() => window.dispatchEvent(new Event('wn:replay')), 30); } },
    { label: 'Random article (new root)', icon: <Shuffle size={14} />, run: surprise },
    { label: 'Copy share link', icon: <Link2 size={14} />, run: share },
    { label: 'Copy trail as Markdown', icon: <FileText size={14} />, run: copyMarkdown },
    { label: 'Download trail (JSON)', icon: <Download size={14} />, run: exportJson },
    { label: 'Import trail (JSON)', icon: <Upload size={14} />, run: () => fileRef.current?.click() },
    { label: 'Start a new trail', icon: <Plus size={14} />, run: newTrail },
    { label: 'Keyboard shortcuts & legend', kbd: '?', icon: <HelpCircle size={14} />, run: () => setHelp(true) },
  ], [goNextOpen, active, activate, mapOpen, surprise, share, copyMarkdown, exportJson, newTrail]);

  // ---------- render ----------
  const depthNow = active ? lineage(trail, active.id).length : 0;
  const showMap = hasTrail && (isMobile ? mobileTab === 'map' : mapOpen);
  const nodeMenuNode = menu?.type === 'node' ? trail.nodes[menu.id] : null;
  const rabbitHtml = article.id === active?.id ? article.data?.html : null;
  const rabbitPage = useMemo(() => active && ({
    id: active.id, title: active.title, url: wikiUrl(active.title), thumbnail: active.thumbnail,
    seeAlso: rabbitHtml ? parseSeeAlsoLinks(rabbitHtml) : [], content: rabbitHtml,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [active?.id, active?.title, active?.thumbnail, rabbitHtml]);

  return (
    <div className="wn-app">
      <header className="wn-topbar">
        <button className="wn-brand" onClick={() => setMenu({ type: 'trails', x: 8, y: 48 })} title="Your trails">
          <img className="wn-logo" src="/favicon-64.png" alt="" />
          <span className="wn-hide-sm">WikiNav</span>
        </button>
        <button className="wn-iconbtn" disabled={trail.hIndex <= 0} onClick={() => dispatch({ type: 'BACK' })} title="Back (Alt ←)"><ArrowLeft size={17} /></button>
        <button className="wn-iconbtn wn-hide-sm" disabled={trail.hIndex >= trail.history.length - 1} onClick={() => dispatch({ type: 'FORWARD' })} title="Forward (Alt →)"><ArrowRight size={17} /></button>
        <button className="wn-search-trigger" onClick={() => setPalette({ initial: '' })}>
          <Search size={15} />
          <span>{hasTrail ? 'Search Wikipedia or jump within your trail' : 'Search Wikipedia'}</span>
          <kbd>{MOD} K</kbd>
        </button>
        <span className="wn-spacer" />
        {hasTrail && (
          <>
            <button className="wn-iconbtn wn-hide-sm" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ type: 'trails', x: r.left, y: r.bottom + 6 }); }} title="Switch, rename or start trails" style={{ maxWidth: 220 }}>
              <Layers size={15} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{trail.name}</span> <ChevronDown size={13} />
            </button>
            <button className="wn-count" onClick={(e) => openQueue(e)} title={`${st.pages} pages read · ${st.forks} forks · ${st.open} open branches. Click to see open branches.`}>
              <span><BookOpen size={13} /> <b>{st.pages}</b><span className="wn-hide-sm"> pages</span></span>
              <span><GitFork size={13} /> <b>{st.forks}</b><span className="wn-hide-sm"> forks</span></span>
              {st.open > 0 && <span className="open wn-hide-sm"><GitBranch size={13} /> <b>{st.open}</b><span className="wn-hide-sm"> open</span></span>}
            </button>
            <button className="wn-iconbtn" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ type: 'share', x: r.right - 240, y: r.bottom + 6 }); }} title="Share & export"><Share2 size={16} /></button>
            <button className={`wn-iconbtn wn-hide-sm ${mapOpen ? 'is-on' : ''}`} onClick={() => setMapOpen((v) => !v)} title="Map (M)"><MapIcon size={16} /></button>
          </>
        )}
        <button className="wn-iconbtn wn-hide-sm" onClick={() => setHelp(true)} title="Shortcuts & legend (?)"><HelpCircle size={16} /></button>
      </header>

      <LineageRail trail={trail} onActivate={activate} />

      <main className="wn-main">
        {!hasTrail ? (
          <Landing
            onSearch={() => setPalette({ initial: '' })}
            onSeed={(s) => go(s, { kind: 'search', text: '' }, { asRoot: true })}
            onRandom={surprise}
            recents={recents.filter((r) => r.id !== trail.id)}
            onOpenTrail={openTrail}
          />
        ) : (
          <>
            {showMap && (
              <>
                <aside className="wn-mappane" style={{ width: leftW }}>
                  <MapPane
                    trail={trail}
                    view={view}
                    setView={setView}
                    onActivate={activate}
                    onMenu={(id, x, y) => setMenu({ type: 'node', id, x, y })}
                    scrub={scrub}
                    setScrub={setScrub}
                    onClose={isMobile ? () => setMobileTab('read') : () => setMapOpen(false)}
                    isMobile={isMobile}
                    hoverId={hoverId}
                  />
                </aside>
                <div className="wn-resizer" onPointerDown={startResize} />
              </>
            )}
            <section className="wn-readerpane">
              {active && (
                <Reader
                  trail={trail}
                  node={active}
                  article={article.id === active.id ? article.data : null}
                  loading={article.loading}
                  error={article.id === active.id ? article.error : null}
                  index={index}
                  onNavigate={(title, via) => go(title, via)}
                  onStash={stash}
                  onActivate={activate}
                  onPatch={(id, patch) => dispatch({ type: 'PATCH', id, patch })}
                  onRabbitHole={() => setRabbit(true)}
                  onRetry={() => setReloadKey((k) => k + 1)}
                  summary={lead?.id === active.id ? lead.s : null}
                  onHoverNode={setHoverId}
                />
              )}
            </section>
          </>
        )}
      </main>

      {hasTrail && (
        <nav className="wn-tabbar">
          <button className={mobileTab === 'read' ? 'is-on' : ''} onClick={() => setMobileTab('read')} aria-label="Read"><span className="ic"><BookOpen size={20} /></span><span className="lb">Read</span></button>
          <button className={mobileTab === 'map' ? 'is-on' : ''} onClick={() => setMobileTab('map')} aria-label="Trail map"><span className="ic"><MapIcon size={20} /></span><span className="lb">Trail</span></button>
          <button className={palette ? 'is-on' : ''} onClick={() => setPalette({ initial: '' })} aria-label="Search"><span className="ic"><Search size={20} /></span><span className="lb">Search</span></button>
          <button className={menu?.type === 'queue' ? 'is-on' : ''} onClick={(e) => openQueue(e)} aria-label="Open branches"><span className="ic"><GitBranch size={20} />{st.open > 0 && <span className="badge">{st.open}</span>}</span><span className="lb">Open</span></button>
        </nav>
      )}

      {palette && (
        <CommandPalette
          trail={trail}
          actions={hasTrail ? actions : actions.filter((a) => /Random|Import|shortcuts/.test(a.label))}
          initial={palette.initial}
          onClose={() => setPalette(null)}
          onOpenTitle={openTitle}
          onActivate={activate}
        />
      )}
      {help && <HelpSheet onClose={() => setHelp(false)} />}

      {menu?.type === 'node' && nodeMenuNode && (
        <Menu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <div className="head">{nodeMenuNode.title}</div>
          <button onClick={() => activate(nodeMenuNode.id)}><BookOpen size={14} /> {nodeMenuNode.status === 'open' ? 'Take this branch' : 'Open'}</button>
          <button onClick={() => dispatch({ type: 'PATCH', id: nodeMenuNode.id, patch: { starred: !nodeMenuNode.starred } })}><Star size={14} /> {nodeMenuNode.starred ? 'Unstar' : 'Star'}</button>
          <button onClick={() => window.open(wikiUrl(nodeMenuNode.title), '_blank', 'noopener')}><ExternalLink size={14} /> Open on Wikipedia</button>
          {nodeMenuNode.parentId && <button onClick={() => dispatch({ type: 'DETACH', id: nodeMenuNode.id })}><Sprout size={14} /> Make it a new root</button>}
          <hr />
          <button className="danger" onClick={() => prune(nodeMenuNode.id)}><Scissors size={14} /> Prune {nodeMenuNode.children.length ? 'branch' : 'page'}</button>
        </Menu>
      )}

      {menu?.type === 'queue' && (
        <Menu x={menu.x} y={menu.y} onClose={() => setMenu(null)} width={340} up={menu.up}>
          <div className="wn-queue-head">
            <span style={{ whiteSpace: 'nowrap' }}>Open branches ({queue.length})</span>
            {queue.length > 0 && <button className="wn-btn primary" onClick={goNextOpen}>Take nearest <kbd className="wn-hide-sm">N</kbd></button>}
          </div>
          {queue.length === 0 && <div className="wn-queue-empty">Nothing waiting. Shift‑click (or long‑press) a link to save it here without leaving the page.</div>}
          {queue.map(({ n, parent, dist }) => (
            <div key={n.id} className="wn-qrow">
              <button className="main" onClick={() => activate(n.id)}>
                <span className="t">{n.title}</span>
                <span className="s">{parent ? `from ${parent.title}` : 'root'}{n.via?.text ? ` · “${n.via.text}”` : ''}{dist != null ? ` · ${dist} step${dist === 1 ? '' : 's'} away` : ''}</span>
              </button>
              <button className="x" title="Dismiss this branch" onClick={(e) => { e.stopPropagation(); prune(n.id); }}><X size={14} /></button>
            </div>
          ))}
        </Menu>
      )}

      {coach && hasTrail && active && !palette && (
        <div className="wn-coach" role="note">
          <Lightbulb size={16} color="var(--open)" style={{ flex: 'none', marginTop: 1 }} />
          <div>
            <b>Three moves to know</b>
            <ul>
              <li><b>Click</b> a link to go deeper. The path shows above the article.</li>
              <li><b>{isMobile ? 'Long‑press' : 'Shift‑click'}</b> a link to save it as an open branch for later.</li>
              {isMobile
                ? <li>Tap <b>Open</b> below to take a saved branch, <b>Trail</b> to see the whole tree.</li>
                : <li>Press <kbd>N</kbd> for the next open branch, <kbd>U</kbd> to go back up, <kbd>?</kbd> for more.</li>}
            </ul>
          </div>
          <button onClick={dismissCoach} title="Got it"><X size={14} /></button>
        </div>
      )}

      {menu?.type === 'share' && (
        <Menu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <button onClick={share}><Link2 size={14} /> Copy share link</button>
          <button onClick={copyMarkdown}><FileText size={14} /> Copy as Markdown outline</button>
          <button onClick={exportJson}><Download size={14} /> Download trail (JSON)</button>
          <button onClick={() => fileRef.current?.click()}><Upload size={14} /> Import trail (JSON)</button>
        </Menu>
      )}

      {menu?.type === 'trails' && (
        <Menu x={menu.x} y={menu.y} onClose={() => { setMenu(null); setRenaming(false); }} width={280}>
          {hasTrail && (renaming ? (
            <div style={{ padding: 6 }}>
              <input
                autoFocus defaultValue={trail.name}
                style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', borderRadius: 8, border: '1px solid var(--line-2)', font: 'inherit' }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { dispatch({ type: 'RENAME', name: e.target.value.trim() || trail.name }); setRenaming(false); setMenu(null); }
                  if (e.key === 'Escape') setRenaming(false);
                }}
              />
            </div>
          ) : (
            <>
              <div className="head">Current trail</div>
              <button onPointerDown={(e) => { e.preventDefault(); setRenaming(true); }} onClick={(e) => e.stopPropagation()}><Pencil size={14} /> Rename “{trail.name}”</button>
            </>
          ))}
          <button onClick={newTrail}><Plus size={14} /> New trail</button>
          {recents.length > 0 && <div className="head">Saved trails</div>}
          {recents.map((r) => (
            <button key={r.id} className={`trailrow ${r.id === trail.id ? 'is-cur' : ''}`} onClick={() => openTrail(r.id)}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
              <small>{r.pages}p{r.open ? ` · ${r.open} open` : ''}</small>
            </button>
          ))}
          {hasTrail && <><hr /><button className="danger" onClick={removeTrail}><Trash2 size={14} /> Delete this trail</button></>}
        </Menu>
      )}

      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; }} />

      {active && (
        <RabbitHoleShelf
          isOpen={rabbit}
          onClose={() => setRabbit(false)}
          currentPage={rabbitPage}
          onLoadPage={({ title }) => { setRabbit(false); go(title, { kind: 'rabbit', text: 'rabbit hole' }); }}
          loadPageData={loadPageData}
          isMobile={isMobile}
        />
      )}

      <Toast toast={toast} onClose={closeToast} />
      <PWAInstallPrompt />
    </div>
  );
}

