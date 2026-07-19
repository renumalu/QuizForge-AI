// Pure SM-2-lite scheduler. Extracted for unit testing — no I/O, no server deps.
// quality: 0 (again) | 3 (hard) | 4 (good) | 5 (easy)

export interface ReviewState {
  repetitions: number;
  interval_days: number;
  ease_factor: number;
}

export interface ScheduleResult extends ReviewState {
  due_at: string; // ISO string
}

export function scheduleReview(
  prev: ReviewState | null,
  quality: 0 | 3 | 4 | 5,
  now: Date = new Date(),
): ScheduleResult {
  let ease = prev?.ease_factor ?? 2.5;
  let reps = prev?.repetitions ?? 0;
  let interval = prev?.interval_days ?? 0;

  if (quality < 3) {
    reps = 0;
    interval = 1;
  } else {
    reps += 1;
    if (reps === 1) interval = 1;
    else if (reps === 2) interval = 3;
    else interval = Math.round(interval * ease);
    ease = Math.max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  }
  const due = new Date(now);
  due.setUTCDate(due.getUTCDate() + interval);
  return { repetitions: reps, interval_days: interval, ease_factor: ease, due_at: due.toISOString() };
}
