// MET values are drawn from the 2024 Adult Compendium of Physical Activities.
// https://pacompendium.com/ (walking, running, bicycling, water and conditioning).
export const CARDIO_ACTIVITIES = [
  { id: 'walking', name: 'Walking', unit: 'km', speedInput: true, incline: true, met: [2.8, 3.8, 4.8] },
  { id: 'running', name: 'Running', unit: 'km', speedInput: true, incline: true, met: [6.5, 8.5, 11] },
  { id: 'swimming', name: 'Swimming', unit: '100m', met: [4.8, 5.8, 9.8] },
  { id: 'cycling', name: 'Cycling', unit: 'speed', speedInput: true, met: [4.3, 7, 10] },
  { id: 'rowing', name: 'Rowing', unit: '500m', met: [5, 7.5, 11] },
  { id: 'elliptical', name: 'Elliptical', met: [5, 5, 9] },
  { id: 'stairs', name: 'Stair climber', met: [4.5, 6.8, 9.3] },
  { id: 'rope', name: 'Jump rope', met: [8.8, 11, 12.3] },
  { id: 'hiking', name: 'Hiking', unit: 'km', speedInput: true, met: [3.8, 5.3, 7.8] },
  { id: 'dance', name: 'Dance cardio', met: [4.8, 7.3, 8] },
  { id: 'ski', name: 'Ski erg', met: [6.8, 10.5, 18] },
  { id: 'water', name: 'Water aerobics', met: [3.5, 5.5, 7.5] },
];

export const getCardioActivity = (id) => CARDIO_ACTIVITIES.find((item) => item.id === id) || CARDIO_ACTIVITIES[0];
export const emptyCardio = () => ({ duration: '', pace: '', speed: '', incline: '', distance: '', effort: 'moderate', completed: false });

export function parsePace(value) {
  const match = String(value || '').trim().match(/^(\d{1,3}):([0-5]\d)$/);
  if (!match) return 0;
  return Number(match[1]) + Number(match[2]) / 60;
}

// Existing sessions may contain min/km pace. Display their equivalent speed.
export function displaySpeed(data = {}) {
  if (data.speed !== '' && data.speed != null) return data.speed;
  const pace = parsePace(data.pace);
  return pace ? String(Math.round(6000 / pace) / 100) : '';
}

export function estimateCardio(activityId, data = {}, weightKg) {
  const activity = getCardioActivity(activityId);
  const minutes = Number(data.duration);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const effort = Math.max(0, ['easy', 'moderate', 'vigorous'].indexOf(data.effort));
  const pace = parsePace(data.pace);
  const unitKm = { km: 1, '100m': 0.1, '500m': 0.5 }[activity.unit];
  let speed = activity.speedInput && Number(data.speed) > 0 ? Number(data.speed) : pace && unitKm ? unitKm * 60 / pace : 0;
  const manualKm = Number(data.distance) * (activity.unit === '100m' || activity.unit === '500m' ? 0.001 : 1);
  if (!(speed > 0) && activity.unit && manualKm > 0) speed = manualKm * 60 / minutes;
  const distanceKm = activity.unit ? (speed > 0 ? speed * minutes / 60 : null) : null;
  let met = activity.met[effort];
  // ACSM treadmill equations are appropriate only within typical steady-state speed ranges.
  // Outside those ranges use the Compendium effort estimate instead.
  const grade = Number(data.incline) / 100;
  if (activity.incline && speed > 0 && Number.isFinite(grade) && grade >= 0 && grade <= 0.25) {
    const metresPerMinute = speed * 1000 / 60;
    const walking = activityId === 'walking' && speed >= 3 && speed <= 6;
    const running = activityId === 'running' && speed >= 8 && speed <= 20;
    if (walking || running) {
      const vo2 = 3.5 + (walking ? 0.1 : 0.2) * metresPerMinute + (walking ? 1.8 : 0.9) * metresPerMinute * grade;
      met = vo2 / 3.5;
    }
  } else if (activityId === 'cycling' && speed > 0) {
    const mph = speed / 1.609344;
    met = mph < 10 ? 4 : mph < 12 ? 6.8 : mph < 14 ? 8 : mph < 16 ? 10 : 12;
  }
  const weight = Number(weightKg);
  const calories = Number.isFinite(weight) && weight >= 25 && weight <= 400 ? Math.round(met * 3.5 * weight / 200 * minutes) : null;
  return { minutes, distanceKm: distanceKm == null ? null : Math.round(distanceKm * 1000) / 1000,
    calories, met: Math.round(met * 100) / 100, weightKg: calories == null ? null : weight };
}

export function validCardio(data, activityId) {
  if (!data || !Number.isFinite(Number(data.duration)) || Number(data.duration) <= 0) return false;
  if (data.pace && !parsePace(data.pace)) return false;
  for (const field of ['speed', 'distance', 'incline']) {
    if (data[field] !== '' && data[field] != null && (!Number.isFinite(Number(data[field])) || Number(data[field]) < 0)) return false;
  }
  if (getCardioActivity(activityId).incline && Number(data.incline) > 25) return false;
  return true;
}

export function summarizeCardio(exercises = []) {
  const entries = exercises.filter((exercise) => exercise.type === 'cardio' && exercise.cardio);
  return entries.reduce((total, entry) => {
    const data = entry.cardio;
    total.count += 1;
    total.minutes += Number(data.duration) || 0;
    if (data.calories != null) total.calories += Number(data.calories) || 0;
    if (data.distanceKm != null) total.distanceKm += Number(data.distanceKm) || 0;
    return total;
  }, { count: 0, minutes: 0, calories: 0, distanceKm: 0 });
}
