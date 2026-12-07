import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, GitBranchPlus, Locate } from 'lucide-react';
import { fetchSummary } from '../lib/wiki';
import { depthOf } from '../lib/trail';

/** Hover card for an article link: what's behind it, and how it relates to your trail. */
export default function LinkPreview({ title, rect, hit, currentId, trail, onEnter, onLeave, onGo, onStash, onJump }) {
  const [s, setS] = useState(null);

  useEffect(() => {
    const ctl = new AbortController();
    setS(null);
    fetchSummary(title, ctl.signal).then(setS).catch(() => {});
    return () => ctl.abort();
  }, [title]);

  const W = 340;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - W - 8);
  const below = rect.bottom + 240 < window.innerHeight;
  const style = below ? { left, top: rect.bottom + 8 } : { left, bottom: window.innerHeight - rect.top + 8 };

  let status = 'New page: clicking extends this branch.';
  if (hit && hit.id === currentId) status = 'This link points back to the page you are reading.';
  else if (hit) {
    const d = depthOf(trail, hit.id);
    const parent = hit.parentId ? trail.nodes[hit.parentId]?.title : null;
    status = hit.status === 'open'
      ? `Open branch you stashed${parent ? ` under “${parent}”` : ''}. Visiting it keeps that lineage.`
      : `Already in your trail at depth ${d}${parent ? `, first reached from “${parent}”` : ''} · ${hit.visits} visit${hit.visits === 1 ? '' : 's'}. Going there records a loop.`;
  }

  return createPortal(
    <div className="wn-preview" style={style} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="body">
        {s?.thumbnail && <img src={s.thumbnail} alt="" />}
        <div style={{ minWidth: 0 }}>
          <h4>{s?.title || title}</h4>
          {s?.description && <div className="d">{s.description}</div>}
          {s ? <p>{s.extract || 'No summary available.'}</p> : <div className="wn-skel" style={{ width: '80%' }} />}
        </div>
      </div>
      <div className="status">{status}</div>
      <div className="actions">
        <button className="wn-btn primary" onClick={onGo}><ArrowRight size={13} /> Go</button>
        {!hit && <button className="wn-btn branch" onClick={onStash} title="Shift‑click or middle‑click a link does the same"><GitBranchPlus size={13} /> Branch later</button>}
        {hit && hit.id !== currentId && <button className="wn-btn" onClick={() => onJump(hit.id)}><Locate size={13} /> Jump to it in trail</button>}
      </div>
    </div>,
    document.body,
  );
}
