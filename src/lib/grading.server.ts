type Correct =
  | { index: number }
  | { indices: number[] }
  | { value: number };

export interface GradedItem {
  question_id: string;
  correct: boolean;
  awarded: number;
  marks: number;
  user_answer: unknown;
  correct_answer: unknown;
  explanation: string | null;
}

export function gradeAnswer(
  type: "mcq" | "multi" | "nat",
  correct: Correct,
  tolerance: number | null,
  user: unknown,
): boolean {
  if (user === null || user === undefined) return false;
  if (type === "mcq") {
    const c = correct as { index: number };
    return typeof user === "number" && user === c.index;
  }
  if (type === "multi") {
    const c = correct as { indices: number[] };
    if (!Array.isArray(user)) return false;
    const u = [...user].sort();
    const cc = [...c.indices].sort();
    return u.length === cc.length && u.every((v, i) => v === cc[i]);
  }
  if (type === "nat") {
    const c = correct as { value: number };
    const n = typeof user === "number" ? user : Number(user);
    if (Number.isNaN(n)) return false;
    const tol = tolerance ?? 0.01;
    return Math.abs(n - c.value) <= tol;
  }
  return false;
}
