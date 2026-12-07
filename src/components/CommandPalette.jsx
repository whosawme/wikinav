import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft, Globe, GitBranch, Circle, Command, Sprout, ArrowRight } from 'lucide-react';
import { searchTitles, titleFromHref, titleKey } from '../lib/wiki';
import { lineage } from '../lib/trail';

const fuzzy = (q, s) => {
  q = q.toLowerCase(); s = s.toLowerCase();
  if (!q) return 1;
  const i = s.indexOf(q);
  if (i >= 0) return 100 - i;
  let j = 0;
  for (const ch of s) if (ch === q[j]) j++;
  return j === q.length ? 10 : 0;
};

/**
 * One box for everything: jump within your trail, search Wikipedia, run actions.
 * Enter = go (as a branch of the current page) · Shift+Enter = start a new root · Alt+Enter = branch later.
 */
export default function CommandPalette({ trail, actions, onClose, onOpenTitle, onActivate, initial = '' }) {
  const [q, setQ] = useState(initial);
  const [remote, setRemote] = useState([]);
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const query = q.trim();
    if (!query || query.startsWith('>') || /^https?:/.test(query)) { setRemote([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      searchTitles(query, ctl.signal).then(setRemote).catch(() => {});
    }, 160);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const items = useMemo(() => {
    const out = [];
    const query = q.trim();
    const actionMode = query.startsWith('>');
    const aq = actionMode ? query.slice(1).trim() : query;

    if (!actionMode) {
      const url = /^https?:/.test(query) ? titleFromHref(query) : null;
      if (url) out.push({ sec: 'Open URL', kind: 'wiki', title: url, sub: query });

      const mine = Object.values(trail.nodes)
        .map((n) => {
          const inNote = query.length > 2 && n.note && n.note.toLowerCase().includes(query.toLowerCase());
          return { n, inNote, score: Math.max(fuzzy(query, n.title), inNote ? 5 : 0) };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || (b.n.lastVisit || 0) - (a.n.lastVisit || 0))
        .slice(0, query ? 6 : 8);
      mine.forEach(({ n, inNote }) => out.push({
        sec: query ? 'In your trail' : 'Recent in your trail',
        kind: 'trail', id: n.id, title: n.title, status: n.status,
        sub: inNote ? `note: “${n.note.slice(0, 80)}”` : (lineage(trail, n.id).slice(0, -1).slice(-3).map((x) => x.title).join(' › ') || 'root'),
      }));
      const known = new Set(Object.values(trail.nodes).map((n) => titleKey(n.title)));
      remote.filter((r) => !known.has(titleKey(r.title))).forEach((r) => out.push({ sec: 'Wikipedia', kind: 'wiki', title: r.title, sub: r.description }));
      if (query && !url && !remote.some((r) => titleKey(r.title) === titleKey(query)) && !known.has(titleKey(query))) {
        out.push({ sec: 'Wikipedia', kind: 'wiki', title: query, sub: 'Open this exact title' });
      }
    }
    actions
      .filter((a) => (actionMode || query) ? fuzzy(aq, a.label) > 0 : true)
      .slice(0, actionMode || !query ? 12 : 4)
      .forEach((a) => out.push({ sec: 'Actions', kind: 'action', ...a, title: a.label }));
    return out;
  }, [q, remote, trail, actions]);

  useEffect(() => { setSel(0); }, [q, remote.length]);
  useEffect(() => {
    listRef.current?.querySelector('.is-sel')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (it, mods = {}) => {
    if (!it) return;
    onClose();
    if (it.kind === 'trail') onActivate(it.id);
    else if (it.kind === 'wiki') onOpenTitle(it.title, mods);
    else if (it.kind === 'action') it.run();
  };

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[sel], { asRoot: e.shiftKey, stash: e.altKey }); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  let lastSec = null;
  const hasTrail = Object.keys(trail.nodes).length > 0;

  return (
    <div className="wn-scrim" onPointerDown={onClose}>
      <div className="wn-palette" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <div className="wn-palette-input">
          <Search size={18} color="var(--ink-3)" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder={hasTrail ? 'Search Wikipedia, jump within your trail, or type > for actions' : 'Search Wikipedia or paste a Wikipedia URL…'}
            aria-label="Search"
            autoComplete="off" autoCorrect="off" spellCheck={false}
          />
          <kbd>esc</kbd>
        </div>
        <div className="wn-palette-list" ref={listRef}>
          {items.length === 0 && <div className="wn-palette-sec">Type to search</div>}
          {items.map((it, i) => {
            const head = it.sec !== lastSec ? <div className="wn-palette-sec" key={`s-${it.sec}`}>{it.sec}</div> : null;
            lastSec = it.sec;
            const icoKind = it.kind === 'trail' ? (it.status === 'open' ? 'k-open' : 'k-visited') : '';
            return (
              <React.Fragment key={`${it.kind}-${it.id || it.title}-${i}`}>
                {head}
                <div
                  className={`wn-palette-item ${i === sel ? 'is-sel' : ''}`}
                  onMouseMove={() => setSel(i)}
                  onClick={(e) => run(it, { asRoot: e.shiftKey, stash: e.altKey })}
                >
                  <div className={`ico ${icoKind}`}>
                    {it.kind === 'trail' ? (it.status === 'open' ? <GitBranch size={14} /> : <Circle size={12} fill="currentColor" />)
                      : it.kind === 'wiki' ? <Globe size={14} /> : (it.icon || <Command size={14} />)}
                  </div>
                  <div className="main">
                    <div className="t">{it.title}</div>
                    {it.sub && <div className="s">{it.sub}</div>}
                  </div>
                  {i === sel && (
                    <div className="hint">
                      {it.kind === 'wiki' && hasTrail ? <><CornerDownLeft size={11} /> branch · <kbd>⇧↵</kbd> new root</>
                        : it.kind === 'trail' ? <><ArrowRight size={11} /> jump</> : it.kbd ? <kbd>{it.kbd}</kbd> : <CornerDownLeft size={11} />}
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
        <div className="wn-palette-foot">
          <span><kbd>↑</kbd> <kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> open as branch of current page</span>
          <span><kbd>⇧↵</kbd> <Sprout size={11} style={{ verticalAlign: -1 }} /> start new root</span>
          <span><kbd>⌥↵</kbd> branch later</span>
          <span><kbd>&gt;</kbd> actions</span>
        </div>
      </div>
    </div>
  );
}
