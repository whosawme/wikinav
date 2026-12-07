import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, ChevronDown, Star } from 'lucide-react';

/** Indented lineage outline — the dense, keyboard-friendly view of the same tree. */
export default function Outline({ trail, spine, onActivate, onMenu, isFuture, hoverId }) {
  const [collapsed, setCollapsed] = useState(() => new Set());
  const activeRef = useRef(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [trail.activeId]);

  const rows = [];
  const walk = (id, depth, guides) => {
    const n = trail.nodes[id];
    if (!n || isFuture(n)) return;
    rows.push({ n, depth, guides });
    if (collapsed.has(id)) return;
    n.children.forEach((c) => walk(c, depth + 1, [...guides, spine.has(id) && spine.has(c) ? 'spine' : 'plain']));
  };
  trail.roots.forEach((r) => walk(r, 0, []));

  const toggle = (id) => setCollapsed((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const count = (n) => {
    let c = 0;
    const st = [...n.children];
    while (st.length) { const x = trail.nodes[st.pop()]; if (!x) continue; c++; st.push(...x.children); }
    return c;
  };

  return (
    <div className="wn-outline" role="tree">
      {rows.map(({ n, depth, guides }) => {
        const active = n.id === trail.activeId;
        const cls = ['wn-orow'];
        if (active) cls.push('is-active');
        else if (spine.has(n.id)) cls.push('is-spine');
        if (n.status === 'open') cls.push('is-open');
        if (n.id === hoverId) cls.push('is-hover');
        const hidden = collapsed.has(n.id) ? count(n) : 0;
        return (
          <div
            key={n.id}
            ref={active ? activeRef : undefined}
            className={cls.join(' ')}
            style={{ paddingLeft: 6 + depth * 16 }}
            role="treeitem"
            aria-selected={active}
            onClick={() => onActivate(n.id)}
            onContextMenu={(e) => { e.preventDefault(); onMenu(n.id, e.clientX, e.clientY); }}
            title={n.via?.text ? `via “${n.via.text}”` : n.title}
          >
            {guides.map((g, i) => (
              <span key={i} className={`wn-guide ${g === 'spine' && i === guides.length - 1 ? 'is-spine' : ''}`} style={{ left: 6 + i * 16 + 13 }} />
            ))}
            <span className="twisty" onClick={(e) => { if (n.children.length) { e.stopPropagation(); toggle(n.id); } }}>
              {n.children.length ? (collapsed.has(n.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />) : null}
            </span>
            {n.thumbnail && n.status !== 'open'
              ? <img className="thumb" src={n.thumbnail} alt="" loading="lazy" />
              : <span className="dot" />}
            <span className="t">{n.title}</span>
            {n.starred && <Star size={11} fill="currentColor" style={{ color: active ? '#fff' : 'var(--star)' }} />}
            {hidden > 0 && <span className="n">+{hidden}</span>}
            {n.visits > 1 && <span className="n">{n.visits}×</span>}
          </div>
        );
      })}
    </div>
  );
}
