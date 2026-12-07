import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as d3 from 'd3';
import { Maximize, LocateFixed, Play, Pause, History, Network, ListTree, X, AlignLeft } from 'lucide-react';
import { lineage } from '../lib/trail';
import { relTime } from './Reader';
import Outline from './Outline';

const NW = 172;
const NH = 46;
const LEVEL = 86;
const TH = 34; // thumbnail diameter
const GAP = 18;
const LEAN_KEY = 'wikinav.mapLean';

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/**
 * Layout of the visit tree (multiple roots share one virtual root).
 * Centered: classic tidy tree. Lean: the current lineage runs straight down the
 * left edge and every side branch packs to its right, so long trails stay in view.
 */
function useLayout(trail, lean, spine) {
  return useMemo(() => {
    const kids = (id) => (trail.nodes[id]?.children || []).filter(c => trail.nodes[c]);
    const roots = trail.roots.filter(r => trail.nodes[r]);
    const pos = {};
    if (!lean) {
      const build = (id) => ({ id, children: kids(id).map(build) });
      const h = d3.hierarchy({ id: '__root', children: roots.map(build) });
      d3.tree().nodeSize([NW + GAP, LEVEL]).separation((a, b) => (a.parent === b.parent ? 1 : 1.2))(h);
      h.descendants().forEach(d => { if (d.depth > 0) pos[d.data.id] = { x: d.x, y: (d.depth - 1) * LEVEL }; });
      return pos;
    }
    const U = NW + GAP;
    const spineFirst = (ids) => [...ids].sort((a, b) => (spine.has(b) ? 1 : 0) - (spine.has(a) ? 1 : 0));
    // Returns { ids: [[id, relX, depth]], right: [maxX per level] } with the node at x=0.
    const place = (id) => {
      const items = [[id, 0, 0]];
      const right = [0];
      spineFirst(kids(id)).forEach((c, i) => {
        const sub = place(c);
        let off = 0;
        if (i > 0) sub.right.forEach((_, lv) => { const r = right[lv + 1]; if (r != null) off = Math.max(off, r + U - sub.left[lv]); });
        sub.ids.forEach(([cid, x, d]) => items.push([cid, x + off, d + 1]));
        sub.right.forEach((r, lv) => { right[lv + 1] = Math.max(right[lv + 1] ?? -Infinity, r + off); });
      });
      const left = [];
      items.forEach(([, x, d]) => { left[d] = Math.min(left[d] ?? Infinity, x); });
      return { ids: items, right, left };
    };
    let x0 = 0;
    spineFirst(roots).forEach((r) => {
      const t = place(r);
      t.ids.forEach(([id, x, d]) => { pos[id] = { x: x + x0, y: d * LEVEL }; });
      x0 += Math.max(...t.right) + U * 1.2;
    });
    return pos;
  }, [trail.nodes, trail.roots, lean, spine]);
}

export default function MapPane({ trail, view, setView, onActivate, onMenu, scrub, setScrub, onClose, isMobile, hoverId }) {
  const svgRef = useRef(null);
  const bodyRef = useRef(null);
  const zoomRef = useRef(null);
  const [tf, setTf] = useState(d3.zoomIdentity);
  const [tip, setTip] = useState(null);
  const [follow, setFollow] = useState(true);
  const userMovedAt = useRef(0);
  const [lean, setLean] = useState(() => { try { return localStorage.getItem(LEAN_KEY) !== '0'; } catch { return true; } });
  const toggleLean = () => setLean((v) => { try { localStorage.setItem(LEAN_KEY, v ? '0' : '1'); } catch {} return !v; });

  // time-scrub filtering
  const firstSeen = useMemo(() => {
    const m = new Map();
    trail.log.forEach((l, i) => { if (!m.has(l.id)) m.set(l.id, i); });
    return m;
  }, [trail.log]);
  const scrubbing = scrub != null && scrub < trail.log.length - 1;
  const cutoff = scrubbing ? trail.log[scrub] : null;
  const isFuture = useCallback((n) => {
    if (!cutoff) return false;
    if (n.status === 'open' || !firstSeen.has(n.id)) return n.created > cutoff.t;
    return firstSeen.get(n.id) > scrub;
  }, [cutoff, firstSeen, scrub]);

  const focusId = scrubbing ? cutoff.id : trail.activeId;
  const spine = useMemo(() => new Set(focusId ? lineage(trail, focusId).map(n => n.id) : []), [trail, focusId]);
  // In lean mode the layout follows the live page, not the scrubbed moment, so replay doesn't reshuffle the tree.
  const liveSpineKey = useMemo(() => (trail.activeId ? lineage(trail, trail.activeId).map(n => n.id).join('|') : ''), [trail, trail.activeId]);
  const liveSpine = useMemo(() => new Set(liveSpineKey ? liveSpineKey.split('|') : []), [liveSpineKey]);
  const pos = useLayout(trail, lean, liveSpine);

  const recency = useMemo(() => {
    const visited = Object.values(trail.nodes).filter(n => n.lastVisit).sort((a, b) => a.lastVisit - b.lastVisit);
    const m = new Map();
    visited.forEach((n, i) => m.set(n.id, visited.length > 1 ? i / (visited.length - 1) : 1));
    return m;
  }, [trail.nodes]);

  // ---- zoom / pan ----
  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const z = d3.zoom().scaleExtent([0.15, 2.5]).on('zoom', (e) => {
      setTf(e.transform);
      if (e.sourceEvent) userMovedAt.current = Date.now();
    });
    zoomRef.current = z;
    svg.call(z).on('dblclick.zoom', null);
    return () => svg.on('.zoom', null);
  }, [view]);

  const bounds = useCallback(() => {
    const ps = Object.values(pos);
    if (!ps.length) return null;
    const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
    return { x0: Math.min(...xs) - NW / 2 - 20, x1: Math.max(...xs) + NW / 2 + 20, y0: Math.min(...ys) - NH - 20, y1: Math.max(...ys) + NH + 20 };
  }, [pos]);

  const fit = useCallback((animate = true) => {
    const b = bounds();
    const svg = svgRef.current;
    if (!b || !svg || !zoomRef.current) return;
    const { width, height } = svg.getBoundingClientRect();
    const k = Math.min(1.2, Math.max(0.15, Math.min(width / (b.x1 - b.x0), height / (b.y1 - b.y0))));
    const tx = lean ? 4 - k * b.x0 : width / 2 - k * (b.x0 + b.x1) / 2;
    const t = d3.zoomIdentity.translate(tx, height / 2 - k * (b.y0 + b.y1) / 2).scale(k);
    const sel = d3.select(svg);
    (animate ? sel.transition().duration(450) : sel).call(zoomRef.current.transform, t);
  }, [bounds, lean]);

  const centerOn = useCallback((id, animate = true) => {
    const p = pos[id];
    const svg = svgRef.current;
    if (!p || !svg || !zoomRef.current) return;
    const { width, height } = svg.getBoundingClientRect();
    const k = Math.max(tf.k, 0.55);
    const ax = lean ? Math.min(width / 2, 24 + k * NW / 2) : width / 2;
    const t = d3.zoomIdentity.translate(ax - k * p.x, height * 0.42 - k * p.y).scale(k);
    const sel = d3.select(svg);
    (animate ? sel.transition().duration(500).ease(d3.easeCubicOut) : sel).call(zoomRef.current.transform, t);
  }, [pos, tf.k, lean]);

  // Expose fit to keyboard shortcut via a custom event
  useEffect(() => {
    const h = () => fit();
    window.addEventListener('wn:fit', h);
    return () => window.removeEventListener('wn:fit', h);
  }, [fit]);

  const didInit = useRef(false);
  useEffect(() => {
    if (view !== 'map') { didInit.current = false; return; }
    if (!didInit.current && Object.keys(pos).length) {
      didInit.current = true;
      const n = Object.keys(pos).length;
      if (n <= 6) fit(false); else centerOn(trail.activeId, false);
    }
  }, [view, pos, fit, centerOn, trail.activeId]);

  // Follow the focus (active page or scrubbed moment) unless the user just panned
  useEffect(() => {
    if (view !== 'map' || !follow || !focusId) return;
    if (Date.now() - userMovedAt.current < 2500) return;
    centerOn(focusId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, follow, view, pos[focusId]?.x, pos[focusId]?.y]);

  // ---- playback ----
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setScrub((s) => {
        const cur = s == null ? 0 : s + 1;
        if (cur >= trail.log.length - 1) { setPlaying(false); return null; }
        return cur;
      });
    }, 650);
    return () => clearInterval(id);
  }, [playing, trail.log.length, setScrub]);

  useEffect(() => {
    const h = () => { setScrub(0); setPlaying(true); };
    window.addEventListener('wn:replay', h);
    return () => window.removeEventListener('wn:replay', h);
  }, [setScrub]);

  const ids = Object.keys(pos);
  const nodes = ids.map(id => trail.nodes[id]).filter(Boolean);

  const edgePath = (a, b) => {
    const y0 = a.y + NH / 2, y1 = b.y - NH / 2, my = (y0 + y1) / 2;
    return `M${a.x},${y0} C${a.x},${my} ${b.x},${my} ${b.x},${y1}`;
  };
  const arcPath = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const bend = Math.min(90, len * 0.35);
    const cx = (a.x + b.x) / 2 - (dy / len) * bend, cy = (a.y + b.y) / 2 + (dx / len) * bend;
    // stop short of the target pill
    const ex = b.x - (dx / len) * 6, ey = b.y - Math.sign(dy || 1) * (NH / 2 + 3);
    return `M${a.x},${a.y} Q${cx},${cy} ${ex},${ey}`;
  };

  const showTip = (n, e) => {
    const r = bodyRef.current.getBoundingClientRect();
    setTip({ n, x: Math.min(e.clientX - r.left + 14, r.width - 270), y: Math.min(e.clientY - r.top + 14, r.height - 140) });
  };

  const scrubEntry = scrubbing ? trail.log[scrub] : null;
  const scrubLabel = scrubEntry ? (() => {
    const n = trail.nodes[scrubEntry.id];
    const verb = { new: 'Discovered', revisit: 'Looped back to', jump: 'Jumped to', history: 'Went back to' }[scrubEntry.kind] || 'Visited';
    return <>Step {scrub + 1}/{trail.log.length} · {verb} <b>{n?.title}</b> · {relTime(scrubEntry.t)}</>;
  })() : <>Live · {trail.log.length} step{trail.log.length === 1 ? '' : 's'}. Drag to replay how this trail grew.</>;

  const manyTicks = trail.log.length > 140;

  return (
    <>
      <div className="wn-maphead">
        <div className="wn-seg">
          <button className={view === 'map' ? 'is-on' : ''} onClick={() => setView('map')}><Network size={13} /> Map</button>
          <button className={view === 'outline' ? 'is-on' : ''} onClick={() => setView('outline')}><ListTree size={13} /> Outline</button>
        </div>
        <span className="wn-spacer" />
        {view === 'map' && (
          <button className={`wn-iconbtn ${lean ? 'is-on' : ''}`} onClick={toggleLean} title={lean ? 'Lean: your current path runs down the left. Click to center the tree.' : 'Lean the tree left so your current path stays in one column'}>
            <AlignLeft size={14} /> <span className="wn-hide-sm">Lean</span>
          </button>
        )}
        {view === 'map' && (
          <button className={`wn-iconbtn ${follow ? 'is-on' : ''}`} onClick={() => setFollow(f => !f)} title="Keep the current page centered">
            <LocateFixed size={14} /> <span className="wn-hide-sm">Follow</span>
          </button>
        )}
        {onClose && <button className="wn-iconbtn" onClick={onClose} title="Hide map (M)"><X size={15} /></button>}
      </div>

      <div className="wn-mapbody" ref={bodyRef}>
        {view === 'outline' ? (
          <Outline trail={trail} spine={spine} onActivate={onActivate} onMenu={onMenu} isFuture={isFuture} hoverId={hoverId} />
        ) : (
          <>
            <svg ref={svgRef} className="wn-mapsvg" onMouseLeave={() => setTip(null)}>
              <defs>
                <marker id="wn-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill="#c026d3" />
                </marker>
                <clipPath id="wn-thumb"><circle r={TH / 2} /></clipPath>
              </defs>
              <g transform={tf.toString()}>
                {nodes.map(n => {
                  if (!n.parentId || !pos[n.parentId]) return null;
                  const cls = ['wn-edge'];
                  if (spine.has(n.id) && spine.has(n.parentId)) cls.push('is-spine');
                  if (n.status === 'open') cls.push('is-open');
                  if (isFuture(n)) cls.push('is-future');
                  return <path key={`e-${n.id}`} className={cls.join(' ')} d={edgePath(pos[n.parentId], pos[n.id])} />;
                })}
                {trail.links.map((l, i) => {
                  if (!pos[l.from] || !pos[l.to]) return null;
                  const fut = cutoff && l.t > cutoff.t;
                  return <path key={`x-${i}`} className={`wn-xlink ${fut ? 'is-future' : ''}`} d={arcPath(pos[l.from], pos[l.to])} markerEnd="url(#wn-arrow)" />;
                })}
                {nodes.map(n => {
                  const p = pos[n.id];
                  const active = n.id === trail.activeId;
                  const onSpine = spine.has(n.id);
                  const cls = ['wn-node'];
                  if (active && !scrubbing) cls.push('is-active');
                  if (scrubbing && n.id === focusId) cls.push('is-then');
                  if (onSpine) cls.push('is-spine');
                  if (n.status === 'open') cls.push('is-open');
                  if (isFuture(n)) cls.push('is-future');
                  if (n.id === hoverId) cls.push('is-hover');
                  const rec = recency.get(n.id);
                  const opacity = onSpine || active || n.status === 'open' || rec == null ? 1 : 0.62 + rec * 0.38;
                  const hasThumb = !!n.thumbnail && n.status !== 'open';
                  const tx = hasThumb ? -NW / 2 + TH + 12 : -NW / 2 + 14;
                  const maxChars = hasThumb ? 17 : 21;
                  const depth = onSpine ? lineage(trail, n.id).length : 0;
                  const sub = n.status === 'open' ? 'open branch'
                    : `${n.visits > 1 ? `${n.visits}× · ` : ''}${relTime(n.lastVisit)}${n.starred ? ' · ★' : ''}`;
                  return (
                    <g
                      key={n.id}
                      className={cls.join(' ')}
                      transform={`translate(${p.x},${p.y})`}
                      style={{ opacity: isFuture(n) ? undefined : opacity }}
                      onClick={(e) => { e.stopPropagation(); setTip(null); onActivate(n.id); }}
                      onContextMenu={(e) => { e.preventDefault(); setTip(null); onMenu(n.id, e.clientX, e.clientY); }}
                      onMouseMove={(e) => showTip(n, e)}
                      onMouseLeave={() => setTip(null)}
                    >
                      {active && !scrubbing && <rect className="halo" x={-NW / 2} y={-NH / 2} width={NW} height={NH} rx={NH / 2} />}
                      <rect className="pill" x={-NW / 2} y={-NH / 2} width={NW} height={NH} rx={NH / 2} />
                      {hasThumb && (
                        <g transform={`translate(${-NW / 2 + 6 + TH / 2},0)`}>
                          <circle r={TH / 2 + 1.5} fill="#fff" />
                          <image href={n.thumbnail} x={-TH / 2} y={-TH / 2} width={TH} height={TH} clipPath="url(#wn-thumb)" preserveAspectRatio="xMidYMid slice" />
                        </g>
                      )}
                      <text className="label" x={tx} y={-1}>{n.status === 'open' ? '+ ' : ''}{clip(n.title, maxChars)}</text>
                      <text className="sub" x={tx} y={13}>{sub}</text>
                      {n.status === 'visited' && (
                        <>
                          <rect className="readbar-bg" x={tx} y={NH / 2 - 7} width={NW / 2 - 22 - tx} height={2} rx={1} />
                          <rect className="readbar" x={tx} y={NH / 2 - 7} width={(NW / 2 - 22 - tx) * Math.min(1, n.read || 0)} height={2} rx={1} />
                        </>
                      )}
                      {onSpine && !active && (
                        <g transform={`translate(${NW / 2 - 4},${-NH / 2 + 2})`}>
                          <circle className="stepbadge" r="8" />
                          <text className="steptext" textAnchor="middle" y="3">{depth}</text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>
            <div className="wn-mapfloat">
              <button className="wn-iconbtn" onClick={() => fit()} title="Fit whole trail (F)"><Maximize size={15} /></button>
              <button className="wn-iconbtn" onClick={() => { userMovedAt.current = 0; centerOn(focusId); }} title="Center on current page"><LocateFixed size={15} /></button>
            </div>
            {!isMobile && (
              <div className="wn-legend">
                <span><i style={{ borderColor: 'var(--accent)' }} />your lineage</span>
                <span><i style={{ borderColor: 'var(--open)', borderTopStyle: 'dashed' }} />open branch</span>
                <span><i style={{ borderColor: 'var(--loop)', borderTopStyle: 'dotted' }} />loop</span>
              </div>
            )}
            {tip && (
              <div className="wn-tip" style={{ left: tip.x, top: tip.y }}>
                <h4>{tip.n.title}</h4>
                {tip.n.description && <div>{tip.n.description}</div>}
                {tip.n.via?.text && <div style={{ marginTop: 4 }}>via “{tip.n.via.text}”{tip.n.via.section ? ` in §${tip.n.via.section}` : ''}</div>}
                <div className="meta">
                  <span>depth {lineage(trail, tip.n.id).length - 1}</span>
                  {tip.n.status === 'open' ? <span>not read yet</span> : <><span>{tip.n.visits} visit{tip.n.visits === 1 ? '' : 's'}</span><span>{Math.round((tip.n.read || 0) * 100)}% read</span></>}
                  {tip.n.children.length > 0 && <span>{tip.n.children.length} branch{tip.n.children.length === 1 ? '' : 'es'}</span>}
                </div>
                {tip.n.note && <div style={{ marginTop: 6, fontStyle: 'italic' }}>“{clip(tip.n.note, 120)}”</div>}
              </div>
            )}
          </>
        )}
      </div>

      {trail.log.length > 1 && (
        <div className="wn-scrub">
          <div className="wn-scrub-row">
            <button className="wn-iconbtn" onClick={() => { if (!playing && !scrubbing) setScrub(0); setPlaying(p => !p); }} title="Replay the trail">
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <div className="wn-scrub-track">
              <div className="wn-scrub-ticks" style={manyTicks ? { gap: 0 } : undefined}>
                {trail.log.map((l, i) => (
                  <span key={i} className={`k-${l.kind} ${scrub == null || i <= scrub ? 'is-past' : ''}`} />
                ))}
              </div>
              <div className="wn-scrub-thumb" style={{ left: `${((scrub ?? trail.log.length - 1) + 0.5) / trail.log.length * 100}%` }} />
              <input
                type="range" min={0} max={trail.log.length - 1} step={1}
                value={scrub ?? trail.log.length - 1}
                onChange={(e) => { setPlaying(false); const v = +e.target.value; setScrub(v >= trail.log.length - 1 ? null : v); }}
                aria-label="Trail timeline"
              />
            </div>
            {scrubbing ? (
              <>
                <button className="wn-iconbtn is-on" onClick={() => { setScrub(null); setPlaying(false); onActivate(cutoff.id); }} title="Open the page at this moment">Go</button>
                <button className="wn-iconbtn" onClick={() => { setScrub(null); setPlaying(false); }} title="Back to now"><History size={14} /></button>
              </>
            ) : null}
          </div>
          <div className="wn-scrub-label">{scrubLabel}</div>
        </div>
      )}
    </>
  );
}
