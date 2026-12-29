import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const extract = (name) => {
  const start = source.indexOf('const ' + name + ' =');
  return source.slice(start, source.indexOf('\n};', start) + 3);
};
const { isReminderDue } = runInNewContext(extract('getLocalDayKey') + '\n' +
  extract('isReminderDue') + '\n;({ isReminderDue })', { Date });

test('reminders wait for the chosen local time and run once per day', () => {
  const now = new Date(2026, 11, 29, 18, 30);
  const reminder = { enabled: true, time: '18:00' };
  assert.equal(isReminderDue(reminder, [], now), true);
  assert.equal(isReminderDue({ ...reminder, time: '19:00' }, [], now), false);
  assert.equal(isReminderDue({ ...reminder, lastNotifiedDay: '2026-12-29' }, [], now), false);
  assert.equal(isReminderDue(reminder, [{ date: now.toISOString() }], now), false);
  assert.equal(isReminderDue({ ...reminder, enabled: false }, [], now), false);
  assert.equal(isReminderDue({ ...reminder, time: '25:99' }, [], now), false);
});
