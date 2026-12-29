import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const extractFunction = (name) => {
  const start = source.indexOf('const ' + name + ' =');
  const end = source.indexOf('\n};', start) + 3;
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
};
const groupStart = source.indexOf('const MUSCLE_GROUPS =');
const groups = source.slice(groupStart, source.indexOf('const WEEKLY_TARGETS =', groupStart));
const { inferMuscleFromExerciseName: detect, classifyAnatomicalPoint: classify, MUSCLE_GROUPS } =
  runInNewContext(groups + '\n' + extractFunction('inferMuscleFromExerciseName') + '\n' +
    extractFunction('classifyAnatomicalPoint') +
    '\n;({ inferMuscleFromExerciseName, classifyAnatomicalPoint, MUSCLE_GROUPS })');

const examples = {
  Chest: ['Bench press', 'DB incline press', 'Cable fly', 'Pec deck', 'Push-ups', 'Chest press'],
  Shoulders: ['Lateral raise', 'DB shoulder press', 'Overhead press', 'Face pull', 'Reverse pec deck', 'Rear fly', 'Upright row', 'Arnold press'],
  Biceps: ['Hammer curl', 'Preacher curl', 'DB biceps curl', 'Barbell curl', 'Chin-up'],
  Triceps: ['Rope pushdown', 'Skull crusher', 'Close-grip bench press', 'Triceps extension', 'Dips', 'Cable kickback'],
  Forearms: ['Wrist curl', 'Reverse curl', "Farmer's walk", 'Suitcase carry', 'Wrist roller'],
  Abs: ['Plank', 'Cable crunch', 'Hanging leg raise', 'Sit-up', 'Pallof press'],
  Traps: ['Barbell shrug', 'DB shrug', 'Rack pull', 'Trap bar shrug'],
  Lats: ['Lat pulldown', 'Seated cable row', 'Pull-up', 'Chest-supported row', 'T-bar row', 'Back'],
  'Lower Back': ['Back extension', 'Good morning', 'Deadlift', 'Reverse hyper'],
  Glutes: ['Hip thrust', 'Glute bridge', 'Cable glute kickback', 'Hip abduction', 'Leg kickback'],
  Quads: ['Back squat', 'Leg press', 'Leg extension', 'Bulgarian split squat', 'Reverse Nordic'],
  Hamstrings: ['Seated leg curl', 'Lying leg curl', 'RDL', 'DB Romanian deadlift', 'Glute-ham raise'],
  Calves: ['Standing calf raise', 'Seated calf raise', 'Calf press'],
};

for (const [muscle, names] of Object.entries(examples)) {
  test('detects ' + muscle, () => {
    for (const name of names) assert.equal(detect(name), muscle, name);
  });
}
test('unknown or empty names require a manual choice', () => {
  assert.equal(detect(''), null);
  assert.equal(detect('My custom movement'), null);
});
test('upper traps extend down both sides of the front neck', () => {
  const traps = MUSCLE_GROUPS.indexOf('Traps');
  for (const x of [-1, 1]) {
    assert.equal(classify(x * 0.023, 0.882, 0.025, 1), traps);
    assert.equal(classify(x * 0.055, 0.854, 0.04, 1), traps);
    assert.equal(classify(x * 0.09, 0.84, 0.05, 1), traps);
    assert.equal(classify(x * 0.065, 0.82, -0.05, -1), traps);
  }
  assert.equal(classify(0.005, 0.875, 0.05, 1), -1);
  assert.equal(classify(0.025, 0.92, 0.06, 1), -1);
  assert.equal(classify(0.145, 0.81, 0.03, 1), MUSCLE_GROUPS.indexOf('Shoulders'));
});
test('quads stay on the thighs and avoid the central groin', () => {
  assert.equal(classify(0.01, 0.53, 0.04, 1), -1);
  assert.equal(classify(0.075, 0.51, 0.04, 1), MUSCLE_GROUPS.indexOf('Quads'));
  assert.equal(classify(-0.06, 0.42, 0.03, 1), MUSCLE_GROUPS.indexOf('Quads'));
});
