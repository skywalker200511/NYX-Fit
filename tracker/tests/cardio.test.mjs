import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDIO_ACTIVITIES, emptyCardio, estimateCardio, parsePace, validCardio, summarizeCardio, displaySpeed } from '../src/cardio.mjs';

test('pace converts to distance for walking and swimming', () => {
  assert.equal(parsePace('6:30'), 6.5);
  assert.equal(parsePace('6:90'), 0);
  assert.equal(estimateCardio('walking', { duration: 30, pace: '12:00', incline: 0 }, 75).distanceKm, 2.5);
  assert.equal(estimateCardio('swimming', { duration: 20, pace: '2:00' }, 75).distanceKm, 1);
});

test('incline and weight affect estimated calories and missing weight is not invented', () => {
  const flat = estimateCardio('walking', { duration: 30, pace: '12:00', incline: 0 }, 75);
  const hill = estimateCardio('walking', { duration: 30, pace: '12:00', incline: 8 }, 75);
  assert.ok(hill.calories > flat.calories);
  assert.ok(estimateCardio('walking', { duration: 30, pace: '12:00' }, 100).calories > flat.calories);
  assert.equal(estimateCardio('walking', { duration: 30 }, null).calories, null);
});

test('speed, manual distance and effort work for different activities', () => {
  assert.equal(estimateCardio('cycling', { duration: 30, speed: 20 }, 70).distanceKm, 10);
  assert.equal(estimateCardio('rowing', { duration: 20, distance: 4000 }, 70).distanceKm, 4);
  assert.ok(estimateCardio('elliptical', { duration: 20, effort: 'vigorous' }, 70).calories >
    estimateCardio('elliptical', { duration: 20, effort: 'easy' }, 70).calories);
  assert.equal(estimateCardio('stairs', { duration: 20 }, 70).distanceKm, null);
  assert.ok(CARDIO_ACTIVITIES.length >= 10);
});

test('invalid entries cannot be completed and summaries use saved estimates', () => {
  assert.equal(validCardio(emptyCardio(), 'walking'), false);
  assert.equal(validCardio({ duration: 10, pace: '5:99' }, 'running'), false);
  assert.equal(validCardio({ duration: 10, incline: -2 }, 'walking'), false);
  assert.equal(validCardio({ duration: 10, incline: 26 }, 'walking'), false);
  assert.equal(validCardio({ duration: 10, pace: '5:30', incline: 2 }, 'running'), true);
  assert.deepEqual(summarizeCardio([{ type: 'cardio', cardio: { duration: 20, calories: 120, distanceKm: 2 } }, { sets: [] }]),
    { count: 1, minutes: 20, calories: 120, distanceKm: 2 });
});

test('walking and running accept km/h and preserve old pace records', () => {
  assert.equal(estimateCardio('walking', { duration: 30, speed: 5, incline: 5 }, 75).distanceKm, 2.5);
  assert.equal(estimateCardio('running', { duration: 30, speed: 10 }, 75).distanceKm, 5);
  assert.equal(displaySpeed({ speed: '', pace: '12:00' }), '5');
  assert.equal(displaySpeed({ speed: '', pace: '6:00' }), '10');
  assert.equal(estimateCardio('walking', { duration: 30, pace: '12:00' }, 75).distanceKm, 2.5);
});
