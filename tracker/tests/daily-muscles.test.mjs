import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const groups = source.slice(source.indexOf('const MUSCLE_GROUPS ='), source.indexOf('const WEEKLY_TARGETS ='));
const logic = source.slice(source.indexOf('// Daily muscle heatmap'), source.indexOf('const matchMeshNameToMuscle ='));
const { getLocalDayKey, getMuscleStatus, getDailyMuscleSets, getFigureMuscleDay } = runInNewContext(
  groups + '\n' + logic + '\n;({ getLocalDayKey, getMuscleStatus, getDailyMuscleSets, getFigureMuscleDay })',
  { Date, inferMuscleFromExerciseName: () => null }
);
const today = new Date(2026, 11, 29, 12).toISOString();
const yesterday = new Date(2026, 11, 28, 23, 59).toISOString();
const day = getLocalDayKey(today);
const sets = (n) => Array.from({ length: n }, () => ({}));

test('thresholds are neutral, green, orange and red', () => {
  for (const [n, level] of [[0,'neutral'],[1,'green'],[2,'orange'],[3,'red'],[4,'red'],[12,'red']]) {
    assert.equal(getMuscleStatus(n).level, level);
  }
});
test('figure retains the latest trained day after midnight and prioritizes today', () => {
  const sessions = [{ date: yesterday, exercises: [{ muscle: 'chest', sets: sets(3) }] }];
  let figure = getFigureMuscleDay(sessions, [], day, false);
  assert.equal(figure.day, getLocalDayKey(yesterday));
  assert.equal(figure.counts.Chest, 3);
  figure = getFigureMuscleDay(sessions, [{ muscle: 'quad', sets: [{ completed: true, completedAt: today }] }], day, true);
  assert.equal(figure.day, day);
  assert.equal(figure.counts.Quads, 1);
  assert.equal(figure.counts.Chest, 0);
});
test('counts each muscle separately across today’s saved sessions', () => {
  const counts = getDailyMuscleSets([
    { date: today, exercises: [{ muscle: 'Chest', sets: sets(4) }, { muscle: 'Biceps', sets: sets(2) }] },
    { date: today, exercises: [{ muscle: 'Chest', sets: sets(2) }] },
    { date: yesterday, exercises: [{ muscle: 'Chest', sets: sets(10) }] }
  ], [], day, false);
  assert.equal(counts.Chest, 6);
  assert.equal(counts.Biceps, 2);
  assert.equal(counts.Quads, 0);
});
test('only checked draft sets count and saved workouts do not double count', () => {
  const draft = [{ muscle: 'Lats', sets: [{ completed: true, completedAt: today }, { completed: false }, { completed: true, completedAt: yesterday }] }];
  assert.equal(getDailyMuscleSets([], draft, day, true).Lats, 1);
  assert.equal(getDailyMuscleSets([], draft, day, false).Lats, 0);
  assert.equal(getDailyMuscleSets([{ date: today, exercises: [{ muscle: 'Lats', sets: sets(1) }] }], draft, day, false).Lats, 1);
});
test('per-set dates handle midnight and old sessions use their session date', () => {
  const counts = getDailyMuscleSets([{ date: today, exercises: [
    { muscle: 'Quads', sets: [{ completedAt: yesterday }, { completedAt: today }, {}, { completed: false }] }
  ] }], [], day, false);
  assert.equal(counts.Quads, 2);
  assert.equal(getLocalDayKey(undefined), null);
});
