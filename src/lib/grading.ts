/**
 * Helpers for judging typed answers. The quizmaster always decides, these only
 * suggest which answers are probably right despite small spelling mistakes.
 */

export function normalizeAnswer(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " en ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(de|het|een|the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/** 1 means identical, 0 means nothing in common. */
export function similarity(a: string, b: string): number {
  const x = normalizeAnswer(a);
  const y = normalizeAnswer(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const distance = levenshtein(x, y);
  return 1 - distance / Math.max(x.length, y.length);
}

export type Suggestion = "match" | "close" | "unlikely";

/**
 * Compares an answer with the correct answer and any accepted variants.
 * Short answers (like numbers or years) must match exactly.
 */
export function suggestVerdict(answer: string, correct: string, accepted: string[] = []): Suggestion {
  const targets = [correct, ...accepted].filter((t) => t.trim() !== "");
  const given = normalizeAnswer(answer);
  if (!given) return "unlikely";
  let best = 0;
  for (const target of targets) {
    const norm = normalizeAnswer(target);
    if (!norm) continue;
    if (norm === given) return "match";
    // Allow the answer to contain the target as a whole word group ("ik denk Amsterdam").
    if (norm.length >= 4 && ` ${given} `.includes(` ${norm} `)) return "match";
    if (/^\d+$/.test(norm) || norm.length <= 3) continue;
    best = Math.max(best, similarity(given, norm));
  }
  if (best >= 0.8) return "close";
  return "unlikely";
}

export interface AnswerGroup<T> {
  key: string;
  label: string;
  items: T[];
  suggestion: Suggestion;
}

/** Groups identical answers so the quizmaster judges each unique answer once. */
export function groupAnswers<T extends { text_answer: string | null }>(
  answers: T[],
  correct: string,
  accepted: string[] = [],
): AnswerGroup<T>[] {
  const groups = new Map<string, AnswerGroup<T>>();
  for (const answer of answers) {
    const text = answer.text_answer ?? "";
    const key = normalizeAnswer(text) || text.trim().toLowerCase();
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(answer);
    } else {
      groups.set(key, { key, label: text.trim(), items: [answer], suggestion: suggestVerdict(text, correct, accepted) });
    }
  }
  const order: Record<Suggestion, number> = { match: 0, close: 1, unlikely: 2 };
  return [...groups.values()].sort(
    (a, b) => order[a.suggestion] - order[b.suggestion] || b.items.length - a.items.length,
  );
}
