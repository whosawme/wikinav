import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Star, ExternalLink, Rabbit, StickyNote, CornerDownRight, GitBranch, Repeat } from 'lucide-react';
import { titleFromHref, titleKey, wikiUrl } from '../lib/wiki';
import LinkPreview from './LinkPreview';

const relTime = (ts) => {
  if (!ts) return '';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
export { relTime };

/** Nearest preceding section heading for an element inside the article. */
const sectionOf = (root, el) => {
  const heads = root.querySelectorAll('h2, h3');
  let found = '';
  for (const h of heads) {
    if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) found = h.textContent.trim();
    else break;
  }
  return found;
};

export default function Reader({
  trail, node, article, loading, error, index,
  onNavigate, onStash, onActivate, onPatch, onRabbitHole, onRetry,
}) {
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const [ticks, setTicks] = useState([]);
  const [view, setView] = useState({ top: 0, h: 1 });
  const [preview, setPreview] = useState(null);
  const [showNote, setShowNote] = useState(false);
  const hoverTimer = useRef(null);
  const hideTimer = useRef(null);
  const restoredFor = useRef(null);

  const parent = node?.parentId ? trail.nodes[node.parentId] : null;
  const html = useMemo(() => article?.html || '', [article]);

  // ---- annotate links with their relationship to the trail ----
  const annotate = useCallback(() => {
    const root = contentRef.current;
    if (!root || !node) return;
    const out = [];
    const seenTitles = new Set();
    root.querySelectorAll('a').forEach((a) => {
      const href = a.getAttribute('href') || '';
      a.classList.remove('wn-l', 'wn-l-visited', 'wn-l-open', 'wn-l-child', 'wn-l-parent');
      a.removeAttribute('data-wn-badge');
      if (href.startsWith('#')) return;
      const title = titleFromHref(href);
      if (!title) {
        if (/^(https?:)?\/\//.test(href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        return;
      }
      a.dataset.wnTitle = title;
      const hit = index.get(titleKey(title));
      if (!hit || hit.id === node.id) return;
      let kind;
      if (hit.parentId === node.id) kind = hit.status === 'open' ? 'open' : 'child';
      else if (hit.id === node.parentId) kind = 'parent';
      else kind = hit.status === 'open' ? 'open' : 'visited';
      // Only badge the first occurrence of a title to keep the text calm
      const first = !seenTitles.has(hit.id);
      seenTitles.add(hit.id);
      a.classList.add('wn-l', `wn-l-${kind}`);
      if (first) {
        a.dataset.wnBadge = kind === 'child' ? `↳ ${hit.visits > 1 ? hit.visits + '×' : 'went'}`
          : kind === 'open' ? 'open' : kind === 'parent' ? '↑ from' : `✓${hit.visits > 1 ? ' ' + hit.visits : ''}`;
        out.push({ el: a, kind, id: hit.id, title: hit.title });
      }
    });
    // Position ticks for the branch gutter
    const sc = scrollRef.current;
    const total = Math.max(sc.scrollHeight, 1);
    const base = sc.getBoundingClientRect().top - sc.scrollTop;
    setTicks(out.filter(o => o.kind !== 'parent').map(o => ({
      ...o, y: (o.el.getBoundingClientRect().top - base) / total,
    })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, node?.id, node?.parentId]);

  useLayoutEffect(() => {
    annotate();
  }, [annotate, html]);

  // Recompute tick positions as images load / layout changes
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(annotate); });
    ro.observe(el);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [annotate]);

  // ---- scroll memory: restore where you left this page ----
  useLayoutEffect(() => {
    const sc = scrollRef.current;
    if (!sc || !node || !html) return;
    if (restoredFor.current === node.id + html.length) return;
    restoredFor.current = node.id + html.length;
    sc.scrollTop = node.scroll || 0;
    setShowNote(!!node.note);
    clearTimeout(hoverTimer.current);
    setPreview(null);
    const read = Math.min(1, (sc.scrollTop + sc.clientHeight) / Math.max(sc.scrollHeight, 1));
    if (read > (node.read || 0)) onPatch(node.id, { read });
  }, [node, html]);

  const scrollSave = useRef(0);
  const onScroll = () => {
    const sc = scrollRef.current;
    if (!sc) return;
    setView({ top: sc.scrollTop / sc.scrollHeight, h: sc.clientHeight / sc.scrollHeight });
    setPreview(null);
    clearTimeout(scrollSave.current);
    scrollSave.current = setTimeout(() => {
      if (!node) return;
      const read = Math.min(1, (sc.scrollTop + sc.clientHeight) / sc.scrollHeight);
      onPatch(node.id, { scroll: sc.scrollTop, read: Math.max(node.read || 0, read) });
    }, 250);
  };
  useEffect(() => {
    const sc = scrollRef.current;
    if (sc) setView({ top: sc.scrollTop / sc.scrollHeight, h: sc.clientHeight / sc.scrollHeight });
  }, [html]);

  // ---- link interactions ----
  const viaFor = (a) => ({
    kind: 'link',
    text: a.textContent.trim().slice(0, 80),
    section: sectionOf(contentRef.current, a),
  });

  const handleClick = (e) => {
    const a = e.target.closest('a');
    if (!a || !contentRef.current.contains(a)) return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      e.preventDefault();
      const target = contentRef.current.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const title = a.dataset.wnTitle || titleFromHref(href);
    if (!title) return; // external links open in a new tab
    e.preventDefault();
    clearTimeout(hoverTimer.current);
    setPreview(null);
    if (e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) onStash(title, viaFor(a));
    else onNavigate(title, viaFor(a));
  };

  const handleAux = (e) => {
    if (e.button !== 1) return;
    const a = e.target.closest('a');
    const title = a && (a.dataset.wnTitle || titleFromHref(a.getAttribute('href')));
    if (!title) return;
    e.preventDefault();
    onStash(title, viaFor(a));
  };

  // Touch: long-press a link = branch later (there is no shift-click on phones)
  const handleContext = (e) => {
    if (!window.matchMedia('(hover: none)').matches) return;
    const a = e.target.closest('a');
    const title = a && (a.dataset.wnTitle || titleFromHref(a.getAttribute('href')));
    if (!title) return;
    e.preventDefault();
    onStash(title, viaFor(a));
  };

  const handleOver = (e) => {
    if (window.matchMedia('(hover: none)').matches) return;
    const a = e.target.closest('a');
    const title = a && a.dataset.wnTitle;
    if (!title) return;
    clearTimeout(hideTimer.current);
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      setPreview({ title, rect: a.getBoundingClientRect(), via: viaFor(a) });
    }, 380);
  };
  const handleOut = (e) => {
    if (!e.target.closest('a')) return;
    clearTimeout(hoverTimer.current);
    hideTimer.current = setTimeout(() => setPreview(null), 220);
  };

  const jumpToTick = (t) => {
    const sc = scrollRef.current;
    const r = t.el.getBoundingClientRect();
    sc.scrollTo({ top: sc.scrollTop + r.top - sc.getBoundingClientRect().top - sc.clientHeight / 3, behavior: 'smooth' });
    t.el.classList.remove('wn-flash');
    void t.el.offsetWidth;
    t.el.classList.add('wn-flash');
  };

  if (!node) return null;
  const childCount = node.children.length;
  const openKids = node.children.filter(c => trail.nodes[c]?.status === 'open').length;
  const loops = trail.links.filter(l => l.to === node.id).map(l => trail.nodes[l.from]).filter(Boolean);

  return (
    <>
      {loading && <div className="wn-loading" />}
      <div className="wn-reader-scroll" ref={scrollRef} onScroll={onScroll}>
        <article className="wn-article">
          <header className="wn-arthead">
            <div className="kicker">
              {parent ? (
                <>
                  <CornerDownRight size={13} />
                  <span>from</span>
                  <button onClick={() => onActivate(parent.id)}>{parent.title}</button>
                  {node.via?.text && node.via.kind === 'link' && (
                    <span>via <span className="quote">“{node.via.text}”</span></span>
                  )}
                  {node.via?.section && <span>in §{node.via.section}</span>}
                  {node.via?.kind === 'search' && <span>via search</span>}
                </>
              ) : (
                <span>Root of trail{node.via?.kind === 'search' ? ' · from search' : ''}</span>
              )}
              {loops.length > 0 && (
                <span title={loops.map(l => l.title).join(', ')} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: 'var(--loop)' }}>
                  · <Repeat size={12} /> also reached from {loops.length === 1 ? loops[0].title : `${loops.length} pages`}
                </span>
              )}
            </div>
            <h1>{article?.title || node.title}</h1>
            {(article?.description || node.description) && <div className="desc">{article?.description || node.description}</div>}
            <div className="tools">
              <button className={`wn-iconbtn ${node.starred ? 'is-star' : ''}`} onClick={() => onPatch(node.id, { starred: !node.starred })} title="Star (S)">
                <Star size={14} fill={node.starred ? 'currentColor' : 'none'} /> {node.starred ? 'Starred' : 'Star'}
              </button>
              <button className="wn-iconbtn" onClick={() => setShowNote(v => !v)} title="Note on this page">
                <StickyNote size={14} /> Note
              </button>
              <button className="wn-iconbtn" onClick={onRabbitHole} title="Explore related pages and topics">
                <Rabbit size={14} /> Rabbit hole
              </button>
              <a className="wn-iconbtn" href={wikiUrl(node.title)} target="_blank" rel="noopener noreferrer" title="Open on Wikipedia">
                <ExternalLink size={14} /> Wikipedia
              </a>
              <span className="wn-spacer" />
              <span className="wn-iconbtn" style={{ cursor: 'default' }} title="Branches leaving this page">
                <GitBranch size={14} /> {childCount - openKids} taken{openKids ? ` · ${openKids} open` : ''}
              </span>
              <span className="wn-iconbtn wn-hide-sm" style={{ cursor: 'default' }}>
                visit {node.visits}{node.lastVisit ? ` · ${Math.round((node.read || 0) * 100)}% read` : ''}
              </span>
            </div>
            {showNote && (
              <textarea
                className="wn-note"
                placeholder="Why does this page matter to your trail? (saved automatically)"
                defaultValue={node.note}
                key={node.id}
                onChange={(e) => onPatch(node.id, { note: e.target.value })}
              />
            )}
            {article?.isDisambiguation && (
              <div className="wn-banner">This is a disambiguation page. Pick the meaning you want: click to go, or shift‑click several to keep them as open branches.</div>
            )}
          </header>

          {error && !loading && (
            <div className="wn-banner">
              Couldn’t load this article ({error}). <button className="wn-btn" onClick={onRetry} style={{ marginLeft: 8 }}>Retry</button>
            </div>
          )}
          {!html && loading && (
            <div>{[90, 75, 95, 60, 85, 70].map((w, i) => <div key={i} className="wn-skel" style={{ width: `${w}%` }} />)}</div>
          )}
          <div
            ref={contentRef}
            className="wiki-content"
            onClick={handleClick}
            onAuxClick={handleAux}
            onContextMenu={handleContext}
            onMouseDown={(e) => { if (e.button === 1 && e.target.closest('a')) e.preventDefault(); }}
            onMouseOver={handleOver}
            onMouseOut={handleOut}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </article>
      </div>

      {/* Branch gutter: where in this article your branches leave from */}
      <div className="wn-gutter" aria-hidden>
        <div className="viewport" style={{ top: `${view.top * 100}%`, height: `${Math.max(view.h * 100, 2)}%` }} />
        {ticks.map((t, i) => (
          <div
            key={i}
            className={`tick k-${t.kind}`}
            style={{ top: `${t.y * 100}%` }}
            title={`${t.kind === 'child' ? 'Branch taken' : t.kind === 'open' ? 'Open branch' : 'Already visited'}: ${t.title}`}
            onClick={() => jumpToTick(t)}
          />
        ))}
      </div>

      {preview && (
        <LinkPreview
          {...preview}
          hit={index.get(titleKey(preview.title))}
          currentId={node.id}
          trail={trail}
          onEnter={() => clearTimeout(hideTimer.current)}
          onLeave={() => { hideTimer.current = setTimeout(() => setPreview(null), 150); }}
          onGo={() => { setPreview(null); onNavigate(preview.title, preview.via); }}
          onStash={() => { setPreview(null); onStash(preview.title, preview.via); }}
          onJump={(id) => { setPreview(null); onActivate(id); }}
        />
      )}
    </>
  );
}
