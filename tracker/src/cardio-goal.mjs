import { estimateCardio } from './cardio.mjs';

// An illustrative energy target, not a personal exercise limit. The midpoint
// of the two Mifflin–St Jeor equations avoids requiring another profile field.
// Reference activity is 4 resting METs for 150 minutes per week.
export function cardioGoal(profile, weightKg, sessions = [], now = new Date()) {
  const age = Number(profile?.age), height = Number(profile?.height), weight = Number(weightKg);
  const resting = 10 * weight + 6.25 * height - 5 * age - 78;
  const personalized = age >= 19 && age <= 78 && height >= 80 && height <= 260 &&
    weight >= 25 && weight <= 400 && resting > 0;
  const daily = age > 0 && age < 18;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!daily) start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  let value = 0;
  for (const session of sessions || []) {
    const date = new Date(session.date);
    if (!Number.isFinite(date.getTime()) || date < start || date > now) continue;
    for (const exercise of session.exercises || []) {
      if (exercise.type !== 'cardio' || !exercise.cardio) continue;
      const data = exercise.cardio;
      const minutes = Number(data.duration);
      if (!Number.isFinite(minutes) || minutes <= 0) continue;
      if (personalized) {
        const met = Number(data.met) || estimateCardio(exercise.activityId, data, weight)?.met;
        if (met > 0) value += met * resting / 1440 * minutes;
      } else {
        value += minutes * (!daily && data.effort === 'vigorous' ? 2 : 1);
      }
    }
  }
  const goal = personalized ? Math.max(1, Math.round(4 * resting * 150 / 1440)) : daily ? 60 : 150;
  const rounded = Math.round(value);
  return { value: rounded, goal, unit: personalized ? 'kcal' : 'min',
    period: daily ? 'Today' : 'This week', personalized,
    progress: Math.min(1, Math.max(0, rounded / goal)) };
}
