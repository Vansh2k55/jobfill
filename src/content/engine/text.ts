/** Pure string helpers shared by all adapters. No DOM access here. */

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "workExperience-2--jobTitle" -> "work experience 2 job title" */
export function splitIdentifier(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.[\]]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(
  'a an the of in on at to for and or is are be you your do does did will would can could have has with by from this that as any if please our we us it'.split(
    ' ',
  ),
);

export function tokens(s: string, dropStop = true): string[] {
  return normalize(s)
    .split(' ')
    .filter((t) => t.length > 1 && (!dropStop || !STOP.has(t)))
    .map(stem);
}

function stem(t: string): string {
  if (t.length > 4 && t.endsWith('ing')) return t.slice(0, -3);
  if (t.length > 3 && t.endsWith('ed')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

/** Dice coefficient over token sets (0..1). */
export function similarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return (2 * inter) / (ta.size + tb.size);
}

// ---------------------------------------------------------------- countries

const COUNTRY_ALIASES: Record<string, string[]> = {
  'United States': ['united states of america', 'united states', 'usa', 'u s a', 'u s', 'america'],
  'United Kingdom': ['united kingdom', 'uk', 'u k', 'great britain', 'britain', 'england'],
  India: ['india', 'bharat'],
  Canada: ['canada'],
  Germany: ['germany', 'deutschland'],
  France: ['france'],
  Ireland: ['ireland'],
  Netherlands: ['netherlands', 'holland'],
  Singapore: ['singapore'],
  Australia: ['australia'],
  'New Zealand': ['new zealand'],
  Japan: ['japan'],
  China: ['china'],
  'United Arab Emirates': ['united arab emirates', 'uae'],
  Switzerland: ['switzerland'],
  Sweden: ['sweden'],
  Spain: ['spain'],
  Italy: ['italy'],
  Poland: ['poland'],
  Israel: ['israel'],
  Brazil: ['brazil'],
  Mexico: ['mexico'],
  'South Korea': ['south korea', 'korea'],
};

/** Canonical country name for a free-text country value, or '' if unknown. */
export function canonicalCountry(s: string): string {
  const n = ` ${normalize(s)} `;
  if (!n.trim()) return '';
  for (const [canon, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (aliases.some((a) => n.trim() === a)) return canon;
  }
  return detectCountries(s)[0] ?? s.trim();
}

/** All distinct countries mentioned in a question. "US" is only matched in upper case. */
export function detectCountries(text: string): string[] {
  const found = new Set<string>();
  const n = ` ${normalize(text)} `;
  for (const [canon, aliases] of Object.entries(COUNTRY_ALIASES)) {
    for (const a of aliases) {
      if (a === 'u s' || a === 'america' || a === 'uk') continue; // handled below / too fuzzy
      if (n.includes(` ${a} `)) found.add(canon);
    }
  }
  if (/\bU\.?S\.?A?\b(?!\w)/.test(text) || /\bU\.S\./.test(text)) found.add('United States');
  if (/\bUK\b|\bU\.K\./.test(text)) found.add('United Kingdom');
  // "South America" etc. would be wrong; only the full "America" when preceded by "of"/"in"
  if (/\b(in|of) America\b/.test(text)) found.add('United States');
  return [...found];
}

export function countryAliases(canon: string): string[] {
  return COUNTRY_ALIASES[canon] ?? [normalize(canon)];
}

// ---------------------------------------------------------------- option matching

export interface OptionMatch {
  index: number;
  score: number;
}

function optionScore(option: string, desired: string): number {
  const o = normalize(option);
  const d = normalize(desired);
  if (!o || !d) return 0;
  if (o === d) return 1;
  // "India (+91)" vs "India"; "Bachelor's Degree" vs "Bachelors Degree"
  if (o.startsWith(d + ' ') || d.startsWith(o + ' ')) {
    const shorter = Math.min(o.length, d.length);
    const longer = Math.max(o.length, d.length);
    return shorter / longer >= 0.35 ? 0.9 : 0.7;
  }
  const compactO = o.replace(/ /g, '');
  const compactD = d.replace(/ /g, '');
  if (compactO === compactD) return 0.97; // "B.Tech" vs "BTech"
  return similarity(option, desired) * 0.95;
}

/**
 * Pick the option that best matches any of the desired values (earlier desired values win ties).
 * Returns null unless the match is confident and unambiguous.
 */
export function bestOption(options: string[], desired: string[], threshold = 0.85): OptionMatch | null {
  for (const want of desired.filter(Boolean)) {
    const scored = options.map((o, index) => ({ index, score: optionScore(o, want) }));
    scored.sort((a, b) => b.score - a.score);
    const [top, second] = scored;
    if (!top || top.score < threshold) continue;
    if (second && second.score >= threshold && top.score - second.score < 0.05 && top.score < 1) {
      // two near-identical candidates: ambiguous
      return null;
    }
    return top;
  }
  return null;
}

const DEGREE_SYNONYMS: Record<string, string[]> = {
  'high-school': ['High School Diploma', 'High School', 'Secondary School', 'GED'],
  diploma: ['Diploma'],
  associate: ["Associate's Degree", 'Associate Degree', 'Associates', 'Associate'],
  bachelor: ["Bachelor's Degree", 'Bachelors Degree', 'Bachelor Degree', 'Bachelors', "Bachelor's", 'Bachelor', 'Undergraduate Degree', 'Undergraduate'],
  master: ["Master's Degree", 'Masters Degree', 'Master Degree', 'Masters', "Master's", 'Master', 'Graduate Degree'],
  doctorate: ['Doctorate', 'Doctor of Philosophy', 'PhD', 'Ph.D.', 'Doctoral Degree'],
};

const DEGREE_ABBREV: Array<[RegExp, string[]]> = [
  [/bachelor of technology/i, ['B.Tech', 'BTech', 'B Tech']],
  [/bachelor of engineering/i, ['B.E.', 'BE', 'B.Eng']],
  [/bachelor of science/i, ['B.S.', 'BS', 'B.Sc', 'BSc']],
  [/bachelor of arts/i, ['B.A.', 'BA']],
  [/master of technology/i, ['M.Tech', 'MTech']],
  [/master of science/i, ['M.S.', 'MS', 'M.Sc', 'MSc']],
  [/master of business administration/i, ['MBA']],
];

/** Desired option texts for a degree dropdown, most specific first. */
export function degreeCandidates(degree: string, level: string): string[] {
  const out = [degree];
  for (const [re, abbrevs] of DEGREE_ABBREV) if (re.test(degree)) out.push(...abbrevs);
  out.push(...(DEGREE_SYNONYMS[level] ?? []));
  return out.filter(Boolean);
}

export function countryCandidates(country: string): string[] {
  const canon = canonicalCountry(country);
  const extra: Record<string, string[]> = {
    'United States': ['United States of America', 'United States', 'USA', 'US'],
    'United Kingdom': ['United Kingdom', 'UK', 'Great Britain'],
  };
  return [country, canon, ...(extra[canon] ?? [])].filter(Boolean);
}

// ---------------------------------------------------------------- dates

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function parseYearMonth(ym: string): { year: string; month: string } | null {
  const m = /^(\d{4})-(\d{1,2})/.exec(ym ?? '');
  if (!m) return null;
  return { year: m[1], month: m[2].padStart(2, '0') };
}

export type DatePart = 'full' | 'month' | 'year';

/** Format a YYYY-MM value for a text box, guided by its placeholder / label. */
export function formatDateForText(ym: string, part: DatePart, hint: string): string {
  const p = parseYearMonth(ym);
  if (!p) return '';
  if (part === 'year') return p.year;
  if (part === 'month') return p.month;
  const h = hint.toLowerCase();
  if (/dd.?mm.?yyyy/.test(h)) return `01/${p.month}/${p.year}`;
  if (/mm.?dd.?yyyy/.test(h)) return `${p.month}/01/${p.year}`;
  if (/yyyy.?mm.?dd/.test(h)) return `${p.year}-${p.month}-01`;
  if (/mm.?yy(?!yy)/.test(h) && !/yyyy/.test(h)) return `${p.month}/${p.year.slice(2)}`;
  return `${p.month}/${p.year}`;
}

/** Desired option texts for a month dropdown. */
export function monthCandidates(ym: string): string[] {
  const p = parseYearMonth(ym);
  if (!p) return [];
  const i = Number(p.month) - 1;
  return [MONTHS[i], MONTHS[i].slice(0, 3), p.month, String(Number(p.month))];
}

export function looksLikeMonthOptions(options: string[]): boolean {
  const n = options.map((o) => normalize(o));
  return MONTHS.filter((m) => n.some((o) => o === m.toLowerCase() || o === m.slice(0, 3).toLowerCase())).length >= 6;
}

export function looksLikeYearOptions(options: string[]): boolean {
  return options.filter((o) => /^\s*(19|20)\d\d\s*$/.test(o)).length >= 5;
}

// ---------------------------------------------------------------- organisations

export function normalizeOrg(s: string): string {
  return normalize(s)
    .replace(/\b(inc|incorporated|ltd|limited|llc|llp|pvt|private|corp|corporation|co|company|gmbh|plc)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameOrg(a: string, b: string): boolean {
  const x = normalizeOrg(a);
  const y = normalizeOrg(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if ((x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))) return true;
  return similarity(x, y) >= 0.8;
}
