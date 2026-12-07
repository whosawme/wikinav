import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, Shuffle, Compass, GitBranchPlus, Network, History, Route } from 'lucide-react';
import { relTime } from './Reader';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

/** Popover menu that closes on outside click / Escape. */
export function Menu({ x, y, onClose, children, width = 240, up = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const down = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key); };
  }, [onClose]);
  const left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
  const top = Math.min(y, window.innerHeight - 40);
  // `up`: y is the anchor's top edge and the menu grows upward from it
  const pos = up ? { bottom: window.innerHeight - y + 8, maxHeight: Math.max(160, y - 70) } : { top, maxHeight: `calc(100vh - ${top + 12}px)` };
  // Portal to <body> so no scroll container or stacking context can clip it (iOS Safari)
  return createPortal(
    <div ref={ref} className="wn-menu" style={{ left, minWidth: width, width, overflowY: 'auto', ...pos }} onClick={(e) => { if (e.target.closest('button')) onClose(); }}>
      {children}
    </div>,
    document.body,
  );
}

export function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onClose, toast.ms || 4200);
    return () => clearTimeout(t);
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <div className="wn-toast" role="status">
      <span>{toast.text}</span>
      {toast.action && <button onClick={() => { toast.action.run(); onClose(); }}>{toast.action.label}</button>}
    </div>
  );
}

const KEYS = [
  ['Navigate', null],
  [`${MOD} K  or  /`, 'Search Wikipedia · jump within trail · actions'],
  ['Alt ←  /  Alt →', 'Back / forward in time'],
  ['U', 'Up the lineage (to the page you came from)'],
  [',  /  .', 'Previous / next sibling branch'],
  ['D', 'Down into the most recent branch'],
  ['N', 'Next open branch (nearest first)'],
  ['Trail', null],
  ['Shift‑click a link', 'Branch later: stash it as an open branch'],
  ['Middle‑click / ⌘‑click', 'Same: branch later'],
  ['Long‑press (touch)', 'Same: branch later'],
  ['Hover a link', 'Preview + where it sits in your trail'],
  ['S', 'Star the current page'],
  ['View', null],
  ['M', 'Show / hide the map'],
  ['O', 'Switch map ↔ outline'],
  ['F', 'Fit the whole trail'],
  ['T', 'Replay the trail (timeline)'],
  ['?', 'This help'],
];

export function HelpSheet({ onClose }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' || e.key === '?') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="wn-scrim" onPointerDown={onClose}>
      <div className="wn-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <h2>How WikiNav keeps you oriented</h2>
        <p className="lede">
          Every page you open becomes a node in your trail, attached to the page you came from. The <b style={{ color: 'var(--accent)' }}>indigo lineage</b> is
          the path from where you started to where you are. <b style={{ color: 'var(--open)' }}>Amber</b> pages are open branches you saved for later.
          <b style={{ color: 'var(--loop)' }}> Magenta</b> arcs are loops: when a link takes you back to a page you already know, the lineage stays intact and a loop is recorded.
          Inside the article, links are tinted by their relationship to your trail, and the strip at the right edge shows where in the page your branches leave from.
        </p>
        <div className="wn-keys">
          {KEYS.map(([k, d], i) => d === null
            ? <h3 key={i}>{k}</h3>
            : <div key={i}><span>{d}</span><kbd>{k}</kbd></div>)}
        </div>
      </div>
    </div>
  );
}

const SEEDS = ['Rabbit', 'Byzantine Empire', 'Octopus', 'Turing machine', 'Silk Road', 'Jazz', 'Black hole', 'Fermentation', 'Voynich manuscript'];

export function Landing({ onSearch, onSeed, onRandom, recents, onOpenTrail }) {
  return (
    <div className="wn-landing">
      <div className="wn-landing-inner">
        <img className="wn-logo" src="/pwa-192x192.png" alt="" width="72" height="72" style={{ marginBottom: 12 }} />
        <h1>Go down the rabbit hole.<br />Never lose the thread.</h1>
        <p className="sub">
          WikiNav turns your Wikipedia wandering into a living map. Every click grows a branch, every detour stays traceable,
          and you always know where you are, how you got here, and what you left open.
        </p>
        <div className="wn-bigsearch" onClick={onSearch} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onSearch(); }}>
          <Search size={20} /> <span style={{ flex: 1 }}>Search Wikipedia or paste a link…</span> <kbd>{MOD} K</kbd>
        </div>
        <div className="wn-seeds">
          {SEEDS.map((s) => <button key={s} onClick={() => onSeed(s)}>{s}</button>)}
          <button onClick={onRandom}><Shuffle size={12} style={{ verticalAlign: -1 }} /> Surprise me</button>
        </div>

        {recents.length > 0 && (
          <div className="wn-recents">
            <h3>Pick up a trail</h3>
            <div className="wn-recents-list">
              {recents.slice(0, 6).map((r) => (
                <button key={r.id} className="wn-recent" onClick={() => onOpenTrail(r.id)}>
                  <div className="t">{r.name}</div>
                  <div className="s">{r.pages} pages{r.open ? ` · ${r.open} open branches` : ''} · {relTime(r.updated)}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="wn-howto">
          <div><Route size={18} color="var(--accent)" /><b>Lineage, always visible</b>The rail at the top is your path from the first page to this one. Forks show other routes you took from each step.</div>
          <div><GitBranchPlus size={18} color="var(--open)" /><b>Branch later</b><span className="demo" style={{ background: 'var(--open-soft)', color: '#9a5a05' }}>Shift‑click · long‑press on touch</span><br />Keep reading while you collect the links you want to follow. Press <kbd>N</kbd> to take the next one.</div>
          <div><Compass size={18} color="var(--visited)" /><b>Links that know your trail</b>Links to pages you’ve seen are tinted and badged, and the right edge of the article shows where your branches leave from.</div>
          <div><History size={18} color="var(--loop)" /><b>Replay the journey</b>Scrub the timeline under the map to watch how your trail grew, and jump back to any moment.</div>
          <div><Network size={18} color="var(--ink-2)" /><b>Map or outline</b>Navigate the tree visually or as a compact outline. Everything is saved locally and shareable as a link.</div>
        </div>
      </div>
    </div>
  );
}
