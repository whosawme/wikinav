import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, GitFork, MoreHorizontal } from 'lucide-react';
import { lineage } from '../lib/trail';

/**
 * Always-visible lineage: root › … › current, then what leaves from here.
 * Each ancestor with other branches shows a fork badge that opens those sibling routes,
 * so you can hop sideways across the tree without opening the map.
 */
export default function LineageRail({ trail, onActivate }) {
  const [menu, setMenu] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const railRef = useRef(null);
  const path = trail.activeId ? lineage(trail, trail.activeId) : [];
  const active = trail.nodes[trail.activeId];

  useEffect(() => { setExpanded(false); }, [trail.activeId]);
  useEffect(() => {
    const r = railRef.current;
    if (r) r.scrollLeft = r.scrollWidth;
  }, [trail.activeId, expanded]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  if (!active) return <div className="wn-rail" />;

  // Collapse the middle of very deep lineages
  let crumbs = path.map((n) => ({ n }));
  if (!expanded && path.length > 6) {
    crumbs = [{ n: path[0] }, { gap: path.length - 4 }, ...path.slice(-3).map((n) => ({ n }))];
  }

  const openFork = (e, n) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ id: n.id, x: r.left, y: r.bottom + 6 });
  };

  const kids = active.children.map((c) => trail.nodes[c]).filter(Boolean);

  return (
    <div className="wn-rail" ref={railRef}>
      <span className="wn-rail-label wn-hide-sm">Lineage</span>
      {crumbs.map((c, i) => {
        if (c.gap) {
          return (
            <React.Fragment key="gap">
              <button className="wn-crumb" onClick={() => setExpanded(true)} title={`Show ${c.gap} more`}>
                <MoreHorizontal size={14} /> {c.gap}
              </button>
              <ChevronRight size={14} className="wn-chev" />
            </React.Fragment>
          );
        }
        const n = c.n;
        const isCur = n.id === active.id;
        // other routes leaving this ancestor (besides the one on the lineage)
        const nextOnPath = path[path.indexOf(n) + 1];
        const others = n.children.filter((x) => x !== nextOnPath?.id && trail.nodes[x]);
        return (
          <React.Fragment key={n.id}>
            <button
              className={`wn-crumb ${isCur ? 'is-current' : ''}`}
              onClick={() => onActivate(n.id)}
              title={n.via?.text ? `${n.title}\nvia “${n.via.text}”` : n.title}
            >
              <span className="t">{n.title}</span>
              {!isCur && others.length > 0 && (
                <span className="fork" onClick={(e) => openFork(e, n)} onPointerDown={(e) => e.stopPropagation()} title={`${others.length} other branch${others.length === 1 ? '' : 'es'} from here`}>
                  <GitFork size={10} /> {others.length}
                </span>
              )}
            </button>
            {i < crumbs.length - 1 && <ChevronRight size={14} className="wn-chev" />}
          </React.Fragment>
        );
      })}
      {kids.length > 0 && (
        <div className="wn-rail-next">
          <ChevronRight size={14} className="wn-chev" />
          {kids.slice(0, 4).map((k) => (
            <button key={k.id} className={`wn-chip ${k.status === 'open' ? 'is-open' : ''}`} onClick={() => onActivate(k.id)} title={k.status === 'open' ? 'Open branch' : 'Branch you took'}>
              <span className="t">{k.status === 'open' ? '+ ' : ''}{k.title}</span>
            </button>
          ))}
          {kids.length > 4 && (
            <button className="wn-chip" onClick={(e) => openFork(e, { id: active.id })}>+{kids.length - 4}</button>
          )}
        </div>
      )}

      {menu && createPortal(
        <div className="wn-menu" style={{ left: Math.min(menu.x, window.innerWidth - 260), top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <div className="head">Branches from {trail.nodes[menu.id]?.title}</div>
          {trail.nodes[menu.id]?.children.map((c) => {
            const k = trail.nodes[c];
            if (!k) return null;
            return (
              <button key={c} onClick={() => { setMenu(null); onActivate(c); }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, flex: 'none', background: k.status === 'open' ? 'transparent' : (path.some(p => p.id === c) ? 'var(--accent)' : '#c9c5bb'), border: k.status === 'open' ? '1.5px dashed var(--open)' : 0 }} />
                <span style={{ flex: 1, fontStyle: k.status === 'open' ? 'italic' : 'normal' }}>{k.title}</span>
                <small style={{ color: 'var(--ink-3)' }}>{k.children.length ? `${k.children.length}↘` : ''}</small>
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
