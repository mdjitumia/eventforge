import type { EventRubric, RubricCriterion } from "./types";

export const DEFAULT_RUBRIC_CRITERIA: RubricCriterion[] = [
  {
    id: "innovation",
    label: "Innovation & Originality",
    description: "Creativity of the idea, novelty of approach, and differentiation.",
    maxScore: 25,
  },
  {
    id: "technical",
    label: "Technical Execution & Architecture",
    description: "Code quality, engineering depth, reliability, and repository cleanliness.",
    maxScore: 30,
  },
  {
    id: "ux",
    label: "Design, Usability & Demo Quality",
    description: "User experience, interface polish, and how smoothly the live demo runs.",
    maxScore: 25,
  },
  {
    id: "impact",
    label: "Real-World Impact & Pitch",
    description: "Practical usefulness, problem fit, and clarity of presentation/docs.",
    maxScore: 20,
  },
];

export function resolveRubric(rubrics: EventRubric[], eventId: string): RubricCriterion[] {
  const found = rubrics.find((r) => r.eventId === eventId);
  if (found && Array.isArray(found.criteria) && found.criteria.length > 0) {
    return found.criteria;
  }
  return DEFAULT_RUBRIC_CRITERIA;
}

export function computeRubricTotals(
  criteria: RubricCriterion[],
  scores: Record<string, number>,
): { total: number; maxPossible: number; pct: number } {
  let total = 0;
  let maxPossible = 0;
  for (const c of criteria) {
    const max = Math.max(1, Number(c.maxScore) || 0);
    maxPossible += max;
    const raw = Number(scores[c.id] ?? 0);
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(max, raw)) : 0;
    total += clamped;
  }
  const roundedTotal = Math.round(total * 100) / 100;
  const pct = maxPossible > 0 ? Math.round((roundedTotal / maxPossible) * 100) : 0;
  return { total: roundedTotal, maxPossible, pct };
}
