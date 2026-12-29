import test from 'node:test';
import assert from 'node:assert/strict';
import { cardioGoal } from '../src/cardio-goal.mjs';

const now = new Date(2026, 11, 29, 12);
const entry = (date, duration = 30, effort = 'moderate') => ({ date, exercises: [
  { type: 'cardio', activityId: 'walking', cardio: { duration, met: 4, effort } }
] });
test('adult goal uses profile metrics, counts this week and caps only the fill', () => {
  const profile = { age: 25, height: 175 };
  const result = cardioGoal(profile, 75, [entry(new Date(2026, 11, 28, 10)), entry(new Date(2026, 11, 20)), entry(new Date(2026, 11, 30))], now);
  assert.equal(result.unit, 'kcal');
  assert.equal(result.goal, Math.round(4 * (750 + 6.25 * 175 - 125 - 78) * 150 / 1440));
  assert.equal(result.value, Math.round(4 * (750 + 6.25 * 175 - 125 - 78) * 30 / 1440));
  assert.notEqual(result.goal, cardioGoal({ age: 40, height: 180 }, 90, [], now).goal);
  const full = cardioGoal(profile, 75, [entry(now, 300)], now);
  assert.equal(full.progress, 1);
  assert.ok(full.value > full.goal);
});
test('younger users get a daily time goal and adults without metrics use weekly minutes', () => {
  const result = cardioGoal({ age: 15 }, 55, [entry(now, 20, 'vigorous'), entry(new Date(2026, 11, 28), 40)], now);
  assert.deepEqual([result.unit, result.goal, result.value, result.period], ['min', 60, 20, 'Today']);
  const fallback = cardioGoal({ age: 80 }, 75, [entry(now, 20, 'vigorous')], now);
  assert.deepEqual([fallback.unit, fallback.goal, fallback.value], ['min', 150, 40]);
});
