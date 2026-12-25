import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { emptyTrail, trailReducer, saveTrail, loadTrail, listTrails, currentTrailId, deleteTrail } from '../src/lib/trail.js';

const run = (trail, ...actions) => actions.reduce(trailReducer, trail);
const visit = (id, asRoot = true) => ({ type: 'VISIT', title: `Article ${id}`, id, asRoot });
const prune = (id) => ({ type: 'PRUNE', id });
const back = { type: 'BACK' };
const forward = { type: 'FORWARD' };
const activate = (id) => ({ type: 'ACTIVATE', id });
const check = (trail, history, hIndex, activeId) => {
  assert.deepEqual(trail.history, history);
  assert.equal(trail.hIndex, hIndex);
  assert.equal(trail.activeId, activeId);
  if (activeId !== null) assert.equal(trail.history[trail.hIndex], activeId);
};

beforeEach(() => {
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key),
    },
  });
});

test('pruning an inactive earlier page preserves the current cursor and both directions', () => {
  const trail = run(emptyTrail(), visit('A'), visit('B'), visit('C'), visit('D'), back);
  const next = run(trail, prune('B'));
  check(next, ['A', 'C', 'D'], 1, 'C');
  check(run(next, back), ['A', 'C', 'D'], 0, 'A');
  check(run(next, forward), ['A', 'C', 'D'], 2, 'D');
});

test('pruning later pages keeps the exact current occurrence of repeated visits', () => {
  const trail = run(emptyTrail(), visit('A'), visit('B'), activate('A'), visit('C'), activate('A'), back, back);
  const next = run(trail, prune('C'));
  check(next, ['A', 'B', 'A', 'A'], 2, 'A');
  check(run(next, back), ['A', 'B', 'A', 'A'], 1, 'B');
  check(run(next, forward), ['A', 'B', 'A', 'A'], 3, 'A');
});

test('pruning the active branch chooses its parent and preserves a valid forward path', () => {
  const trail = run(emptyTrail(), visit('A'), visit('B', false), visit('C', false), visit('D'), back);
  const next = run(trail, prune('B'));
  check(next, ['A', 'D'], 0, 'A');
  assert.deepEqual(Object.keys(next.nodes), ['A', 'D']);
  assert.deepEqual(next.nodes.A.children, []);
  // The fallback is already the preceding history entry, so forward remains available.
  check(run(next, forward), ['A', 'D'], 1, 'D');
});

test('pruning an active root keeps history aligned', () => {
  const trail = run(emptyTrail(), visit('A'), visit('B'), visit('C'), back);
  const next = run(trail, prune('B'));
  check(next, ['A', 'C'], 0, 'A');
  check(run(next, forward), ['A', 'C'], 1, 'C');
});

test('a different active fallback truncates only the forward path', () => {
  const trail = run(emptyTrail(), visit('A'), visit('B', false), visit('C'), activate('B'), visit('D'), back);
  const next = run(trail, prune('B'));
  check(next, ['A', 'C', 'A'], 2, 'A');
  check(run(next, back), ['A', 'C', 'A'], 1, 'C');
  assert.equal(run(next, forward), next);
});

test('redirecting an active leaf to a known article keeps the cursor aligned', () => {
  const trail = run(emptyTrail(), visit('A'), visit('B'), visit('Alias'));
  const next = run(trail, { type: 'RESOLVE', id: 'Alias', title: 'Article A' });
  check(next, ['A', 'B', 'A'], 2, 'A');
  assert.equal(next.nodes.A.aliases.includes('article alias'), true);
  check(run(next, back), ['A', 'B', 'A'], 1, 'B');
});

test('pruning the last root removes its saved snapshot and does not affect other trails', () => {
  const other = run(emptyTrail(), visit('Other'));
  const trail = run(emptyTrail(), visit('A'), visit('B', false));
  saveTrail(other);
  saveTrail(trail);
  const next = run(trail, prune('A'));
  check(next, [], -1, null);
  saveTrail(next);
  assert.equal(currentTrailId(), null);
  assert.equal(loadTrail(trail.id), null);
  assert.deepEqual(loadTrail(other.id), other);
  assert.deepEqual(listTrails().map(t => t.id), [other.id]);
  // Undo restores the original snapshot and current pointer.
  saveTrail(trail);
  assert.equal(currentTrailId(), trail.id);
  assert.deepEqual(loadTrail(trail.id), trail);
});

test('a new blank trail clears the current selection without deleting the old trail', () => {
  const old = run(emptyTrail(), visit('Old'));
  const blank = emptyTrail();
  saveTrail(old);
  saveTrail(blank);
  assert.equal(currentTrailId(), null);
  assert.deepEqual(loadTrail(old.id), old);
  assert.deepEqual(listTrails().map(t => t.id), [old.id]);
  const next = run(blank, visit('New'));
  saveTrail(next);
  assert.equal(currentTrailId(), next.id);
  assert.deepEqual(listTrails().map(t => t.id), [next.id, old.id]);
});

test('deleting a trail clears the current pointer only when deleting the current trail', () => {
  const first = run(emptyTrail(), visit('First'));
  const second = run(emptyTrail(), visit('Second'));
  saveTrail(first);
  saveTrail(second);
  deleteTrail(first.id);
  assert.equal(currentTrailId(), second.id);
  deleteTrail(second.id);
  assert.equal(currentTrailId(), null);
  assert.deepEqual(listTrails(), []);
});
