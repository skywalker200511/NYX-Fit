import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkoutDraft, lastWorkoutForSplit } from '../src/workout-prefill.mjs';

const split = { id: 'push', name: 'Push', exercises: [{ id: 'bench', name: 'Bench press' }, { id: 'fly', name: 'Fly' }] };
const sessions = [
  { id: 'old', splitId: 'push', date: '2026-12-01', exercises: [{ name: 'Bench press', sets: [{ weight: 40, reps: 8 }] }] },
  { id: 'new', splitId: 'push', date: '2026-12-02', exercises: [{ name: 'Bench press', sets: [{ weight: 50, reps: 10 }, { weight: 55, reps: 8 }, { weight: 99, reps: 1, completed: false }] }] },
  { id: 'other', splitId: 'legs', date: '2026-12-03', exercises: [] },
];

test('copies all completed sets of the latest matching workout as unchecked editable values', () => {
  assert.equal(lastWorkoutForSplit(split, sessions).id, 'new');
  const draft = buildWorkoutDraft(split, sessions);
  assert.deepEqual(draft[0].sets.map(({ weight, reps, completed }) => [weight, reps, completed]),
    [['50', '10', false], ['55', '8', false]]);
  assert.equal(draft[1].sets[0].weight, '');
  draft[0].sets[0].weight = '60';
  assert.equal(sessions[1].exercises[0].sets[0].weight, 50);
});

test('keeps an in-progress draft and supports legacy workout names', () => {
  const existing = [{ id: 'bench', sets: [{ weight: '65', completed: true }] }];
  assert.equal(buildWorkoutDraft(split, sessions, existing)[0], existing[0]);
  assert.equal(lastWorkoutForSplit(split, [{ splitName: ' push ', date: '2026-12-04' }]).splitName, ' push ');
});

test('cardio values are prefilled without carrying completion or old estimates', () => {
  const cardioSplit = { id: 'run', name: 'Run', exercises: [{ id: 'r', name: 'Running', type: 'cardio', activityId: 'running' }] };
  const draft = buildWorkoutDraft(cardioSplit, [{ splitId: 'run', date: '2026-12-04', exercises: [{ id: 'r', name: 'Running', type: 'cardio', cardio: { duration: 30, pace: '6:00', completed: true, calories: 300 } }] }]);
  assert.equal(draft[0].cardio.duration, '30');
  assert.equal(draft[0].cardio.completed, false);
  assert.equal(draft[0].cardio.calories, undefined);
});
