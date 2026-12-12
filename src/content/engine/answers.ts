import type { AnswerCategory, SavedAnswer } from '../../shared/types';
import { canonicalCountry, countryAliases, detectCountries, normalize, similarity } from './text';

export function classifyQuestion(q: string): AnswerCategory {
  const t = q.toLowerCase();
  if (/sponsor|h-?1b|visa status|immigration (support|petition)|employment visa/.test(t)) return 'sponsorship';
  if (
    /authori[sz]ed to work|authori[sz]ation to work|work authori[sz]ation|legally (eligible|authori[sz]ed|permitted|able)|right to work|eligible to work|permitted to work|permission to work|work permit/.test(
      t,
    )
  )
    return 'work-authorization';
  return 'general';
}

const NEGATIONS = /\b(not|no|without|never|unable|cannot|can't|don't|doesn't|won't)\b/g;

/** Negation words flip the meaning of a yes/no answer, so they must line up exactly. */
function polarity(q: string): number {
  return (q.toLowerCase().match(NEGATIONS) ?? []).length % 2;
}

/** Remove country names so "United States" and "U.S." phrasing compare equal. */
function withoutCountries(q: string): string {
  let n = ` ${normalize(q)} `;
  for (const c of detectCountries(q)) for (const a of countryAliases(c)) n = n.split(` ${a} `).join(' ');
  return n.replace(/\b(us|usa|uk)\b/g, ' ');
}

export type AnswerLookup =
  | { kind: 'answer'; answer: string; saved: SavedAnswer }
  | { kind: 'review'; reason: string }
  | { kind: 'none' };

const SENSITIVE_THRESHOLD = 0.7;
const GENERAL_THRESHOLD = 0.8;

/**
 * Find a saved answer for a question on the page.
 * Work-authorization / sponsorship answers are only used when the category, the country and the
 * wording all match a saved answer; anything else is returned as "review" for the user.
 */
export function lookupAnswer(question: string, saved: SavedAnswer[]): AnswerLookup {
  const category = classifyQuestion(question);
  const q = withoutCountries(question);

  if (category === 'general') {
    const scored = saved
      .filter((s) => s.category === 'general' && s.answer.trim())
      .map((s) => ({ s, score: similarity(q, withoutCountries(s.question)) }))
      .filter((x) => x.score >= GENERAL_THRESHOLD && polarity(x.s.question) === polarity(question))
      .sort((a, b) => b.score - a.score);
    if (!scored.length) return { kind: 'none' };
    const answers = new Set(scored.filter((x) => x.score >= scored[0].score - 0.05).map((x) => normalize(x.s.answer)));
    if (answers.size > 1) return { kind: 'review', reason: 'Several saved answers fit this question' };
    return { kind: 'answer', answer: scored[0].s.answer, saved: scored[0].s };
  }

  const label = category === 'sponsorship' ? 'Sponsorship' : 'Work authorization';
  const countries = detectCountries(question);
  if (countries.length === 0) return { kind: 'review', reason: `${label} question does not name a country` };
  if (countries.length > 1) return { kind: 'review', reason: `${label} question mentions several countries` };
  const country = countries[0];

  const sameCountry = saved.filter(
    (s) => s.category === category && s.answer.trim() && canonicalCountry(s.country) === country,
  );
  if (!sameCountry.length) return { kind: 'review', reason: `No saved ${label.toLowerCase()} answer for ${country}` };

  const scored = sameCountry
    .map((s) => ({ s, score: similarity(q, withoutCountries(s.question)) }))
    .filter((x) => x.score >= SENSITIVE_THRESHOLD && polarity(x.s.question) === polarity(question))
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { kind: 'review', reason: `${label} question is worded differently from your saved one` };
  const answers = new Set(scored.map((x) => normalize(x.s.answer)));
  if (answers.size > 1) return { kind: 'review', reason: `Conflicting saved ${label.toLowerCase()} answers` };
  return { kind: 'answer', answer: scored[0].s.answer, saved: scored[0].s };
}
