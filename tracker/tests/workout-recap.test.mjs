import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const groups = source.slice(source.indexOf('const MUSCLE_GROUPS ='), source.indexOf('const WEEKLY_TARGETS ='));
const helpers = source.slice(source.indexOf('// Summaries count completed sets'), source.indexOf('// CLEAN EMPTY INITIAL STATE'));
const { getWorkoutMetrics, findPreviousWorkout, buildWorkoutRecap, formatWorkoutDuration } =
  runInNewContext(groups + '\n' + helpers + '\n;({ getWorkoutMetrics, findPreviousWorkout, buildWorkoutRecap, formatWorkoutDuration })', { Date });
const exercise = (weight, reps, extra = {}) => ({ name: 'Bench press', muscle: 'Chest', sets: [{ weight, reps, ...extra }] });

test('metrics count completed sets and primary muscle once per set', () => {
  const result = getWorkoutMetrics([exercise(50, 10), exercise(100, 5, { completed: false }), exercise(60, 8)]);
  assert.equal(result.sets, 2);
  assert.equal(result.byExercise['bench press'].reps, 18);
  assert.equal(result.volume, 980);
  assert.equal(result.byExercise['bench press'].volume, 980);
  assert.equal(result.muscles.Chest, 2);
  assert.equal(result.byExercise['bench press'].bestWeight, 60);
});
test('volume uses completed saved sets and excludes cardio and invalid weights', () => {
  const result = getWorkoutMetrics([
    { name: 'Squat', muscle: 'Quads', sets: [{ weight: '80', reps: '5' }, { weight: 90, reps: 4, completed: true }, { weight: 100, reps: 2, completed: false }] },
    { name: 'Row', sets: [{ weight: 12.5, reps: 8 }, { weight: 'bad', reps: 10 }, { weight: Infinity, reps: 1 }] },
    { type: 'cardio', name: 'Walking', sets: [{ weight: 100, reps: 10 }] }
  ]);
  assert.equal(result.volume, 860);
  assert.equal(result.byExercise.squat.volume, 760);
  assert.equal(result.byExercise.row.volume, 100);
  assert.equal(result.sets, 5);
});
test('recap compares against the latest matching workout and records elapsed time', () => {
  const previous = { id: 'a', splitId: 'push', splitName: 'Push', date: '2026-12-20T12:00:00Z', exercises: [exercise(50, 10)] };
  const other = { id: 'b', splitId: 'legs', splitName: 'Legs', date: '2026-12-24T12:00:00Z', exercises: [] };
  const current = { id: 'c', splitId: 'push', splitName: 'Push', startedAt: '2026-12-29T12:00:00Z',
    date: '2026-12-29T12:42:30Z', endedAt: '2026-12-29T12:42:30Z', exercises: [exercise(55, 10)] };
  assert.equal(findPreviousWorkout(current, [previous, other, current]).id, 'a');
  const recap = buildWorkoutRecap(current, previous);
  assert.equal(recap.durationSeconds, 2550);
  assert.equal(recap.improvements[0].unit, 'kg');
  assert.equal(recap.improvements[0].delta, 5);
  assert.equal(formatWorkoutDuration(recap.durationSeconds), '42m 30s');
});
test('legacy and first sessions do not invent duration or improvements', () => {
  const session = { id: 'a', splitName: 'Pull', date: '2026-12-20T12:00:00Z', exercises: [exercise(0, 12)] };
  const recap = buildWorkoutRecap(session);
  assert.equal(recap.durationSeconds, null);
  assert.equal(recap.previousDate, null);
  assert.equal(recap.improvements.length, 0);
  assert.equal(formatWorkoutDuration(null), '—');
});
test('only comparable improvements are listed', () => {
  const previous = { date: '2026-12-20T12:00:00Z', exercises: [exercise(50, 10)] };
  const heavier = buildWorkoutRecap({ date: '2026-12-29T12:00:00Z', exercises: [exercise(60, 8)] }, previous);
  assert.equal(heavier.improvements[0].delta, 10);
  assert.equal(heavier.improvements[0].unit, 'kg');
  const moreReps = buildWorkoutRecap({ date: '2026-12-29T12:00:00Z', exercises: [exercise(50, 12)] }, previous);
  assert.equal(moreReps.improvements[0].delta, 2);
  assert.equal(moreReps.improvements[0].unit, 'reps');
  const lighter = buildWorkoutRecap({ date: '2026-12-29T12:00:00Z', exercises: [exercise(40, 15)] }, previous);
  assert.equal(lighter.improvements.length, 0);
});
test('legacy workout names match when an id is missing', () => {
  const old = { id: 'a', splitName: 'Push', date: '2026-12-20T12:00:00Z' };
  const current = { id: 'b', splitId: 'push', splitName: 'Push', date: '2026-12-29T12:00:00Z' };
  assert.equal(findPreviousWorkout(current, [old]).id, 'a');
});
