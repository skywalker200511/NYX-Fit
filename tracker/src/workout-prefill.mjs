import { emptyCardio } from './cardio.mjs';

const key = (name) => String(name || '').trim().toLowerCase();
export function lastWorkoutForSplit(split, sessions = []) {
  if (!split) return null;
  return sessions.filter((session) => session.splitId && split.id
    ? session.splitId === split.id : key(session.splitName) === key(split.name))
    .sort((a, b) => new Date(b.date) - new Date(a.date))[0] || null;
}

export function buildWorkoutDraft(split, sessions = [], existing = []) {
  const previous = lastWorkoutForSplit(split, sessions);
  const available = [...(previous?.exercises || [])];
  const current = new Map(existing.map((exercise) => [exercise.id, exercise]));
  return (split.exercises || []).map((exercise) => {
    if (current.has(exercise.id)) return current.get(exercise.id);
    let index = available.findIndex((item) => item.id && item.id === exercise.id);
    if (index < 0) index = available.findIndex((item) => key(item.name) === key(exercise.name) &&
      Boolean(item.type === 'cardio') === Boolean(exercise.type === 'cardio'));
    const prior = index >= 0 ? available.splice(index, 1)[0] : null;
    if (exercise.type === 'cardio') {
      const fields = emptyCardio();
      for (const field of ['duration', 'pace', 'speed', 'incline', 'distance', 'effort']) {
        if (prior?.cardio?.[field] != null) fields[field] = String(prior.cardio[field]);
      }
      return { ...exercise, cardio: { ...fields, completed: false }, sets: [] };
    }
    const sets = (prior?.sets || []).filter((set) => set.completed !== false);
    return { ...exercise, sets: (sets.length ? sets : [{ weight: '', reps: '' }]).map((set, index) => ({
      id: `${exercise.id}-set-${index}`, weight: String(set.weight ?? ''), reps: String(set.reps ?? ''), completed: false,
    })) };
  });
}
