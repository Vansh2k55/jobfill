import { isVisible } from './dom';
import { getLabel, isRequired, rawLabel, sectionOf, type SectionKind } from './labels';
import { splitIdentifier, type DatePart } from './text';

export type Widget =
  | 'text'
  | 'textarea'
  | 'select'
  | 'combobox' // typeable: react-select, Workday search prompt, aria-autocomplete inputs
  | 'listbox' // button that opens a listbox (Workday dropdown)
  | 'radio'
  | 'checkbox'
  | 'date'
  | 'month'
  | 'number'
  | 'file';

export type FieldKey =
  | 'firstName' | 'lastName' | 'fullName' | 'preferredName' | 'email'
  | 'phone' | 'phoneCountryCode'
  | 'addressLine1' | 'addressLine2' | 'city' | 'state' | 'postalCode' | 'country' | 'location'
  | 'linkedin' | 'github' | 'portfolio'
  | 'school' | 'degree' | 'fieldOfStudy' | 'gpa' | 'gpaScale'
  | 'company' | 'jobTitle' | 'workLocation' | 'current' | 'description'
  | 'startDate' | 'endDate'
  | 'skills'
  | 'resume';

/** Keys whose value comes from one education/experience entry. */
export const EDU_KEYS = new Set<FieldKey>(['school', 'degree', 'fieldOfStudy', 'gpa', 'gpaScale']);
export const WORK_KEYS = new Set<FieldKey>(['company', 'jobTitle', 'workLocation', 'current', 'description']);

export interface Field {
  el: HTMLElement;
  widget: Widget;
  label: string;
  required: boolean;
  section: SectionKind;
  key: FieldKey | null;
  /** For date fields: which piece this control holds. */
  datePart?: DatePart;
  /** Which repeated section this field belongs to ('work' | 'education') if any. */
  entryKind?: 'work' | 'education';
  /** Radio group members (only for widget === 'radio'). */
  radios?: HTMLInputElement[];
  /** The label reads like a question ("Are you…?") rather than a field name. */
  question: boolean;
  hint: string;
}

const CANDIDATES =
  'input, select, textarea, button[aria-haspopup="listbox"], [role="combobox"]:not(input):not(:has(input))';

export function detectWidget(el: HTMLElement): Widget | null {
  if (el instanceof HTMLSelectElement) return 'select';
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (el instanceof HTMLInputElement) {
    const t = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'password'].includes(t)) return null;
    if (t === 'file') return 'file';
    if (t === 'checkbox') return 'checkbox';
    if (t === 'radio') return 'radio';
    if (t === 'date') return 'date';
    if (t === 'month') return 'month';
    if (t === 'number') return 'number';
    if (
      el.getAttribute('role') === 'combobox' ||
      el.getAttribute('aria-autocomplete') === 'list' ||
      el.getAttribute('aria-autocomplete') === 'both' ||
      el.getAttribute('data-automation-id') === 'searchBox'
    )
      return 'combobox';
    return 'text';
  }
  if (el.matches('button[aria-haspopup="listbox"], [role="combobox"]')) return 'listbox';
  return null;
}

interface Rule {
  key: FieldKey;
  re: RegExp;
  /** Only applies inside these sections (unless the label is explicit enough, see `anywhere`). */
  kinds?: SectionKind[];
  anywhere?: RegExp;
}

// Order matters: more specific rules first.
const RULES: Rule[] = [
  { key: 'linkedin', re: /linked ?in/ },
  { key: 'github', re: /git ?hub/ },
  { key: 'email', re: /e ?mail/ },
  { key: 'phoneCountryCode', re: /country (phone )?code|phone (country|extension) code|dial(l)?ing code|country phone/ },
  { key: 'phone', re: /\bphone( number)?\b|\bmobile\b|\btelephone\b|\bcell\b/ },
  { key: 'preferredName', re: /preferred (first )?name|nick ?name|known as/ },
  { key: 'firstName', re: /\bfirst ?name\b|\bgiven ?name\b|^first$|\bfname\b/ },
  { key: 'lastName', re: /\blast ?name\b|\bfamily ?name\b|\bsurname\b|^last$|\blname\b/ },
  { key: 'fullName', re: /^(full |your |legal |candidate )?name$|\bfull name\b/ },
  { key: 'resume', re: /resume|résumé|\bcv\b|curriculum vitae/ },
  { key: 'current', re: /currently (work|study|attend)|current (role|job|position|employer|company)$|i work here|still (work|employed)|present$/ },
  { key: 'gpaScale', re: /gpa scale|cgpa scale|grade scale|out of|maximum (gpa|cgpa)/ },
  { key: 'gpa', re: /\bc?gpa\b|grade point|overall result|cumulative grade|\bgrades?\b|\bpercentage\b/, kinds: ['education'], anywhere: /\bc?gpa\b|grade point/ },
  { key: 'fieldOfStudy', re: /field of study|\bmajor\b|discipline|area of study|course of study|speciali[sz]ation|concentration|\bbranch\b/, kinds: ['education'], anywhere: /field of study|\bmajor\b|discipline/ },
  { key: 'degree', re: /\bdegree\b|qualification|level of education/, kinds: ['education'], anywhere: /\bdegree\b|highest (level of )?education/ },
  { key: 'school', re: /school|university|college|institution/, kinds: ['education'], anywhere: /school|university|college|institution/ },
  { key: 'company', re: /company|employer|organi[sz]ation/, kinds: ['work'], anywhere: /\b(current|most recent) (company|employer)\b|\bemployer name\b/ },
  { key: 'jobTitle', re: /job title|\btitle\b|position|\brole\b(?! description)|designation/, kinds: ['work'], anywhere: /\b(current|most recent) (job )?title\b|\bjob title\b/ },
  { key: 'description', re: /description|responsibilit|duties|summary|achievements/, kinds: ['work'] },
  { key: 'workLocation', re: /\blocation\b|\bcity\b/, kinds: ['work'] },
  { key: 'addressLine2', re: /address (line )?2|apartment|\bapt\b|suite|\bunit\b/ },
  { key: 'addressLine1', re: /address (line )?1|street|^address$|^address line|home address|mailing address/ },
  { key: 'postalCode', re: /postal|\bzip\b|post ?code|pin ?code/ },
  { key: 'city', re: /\bcity\b|\btown\b/ },
  { key: 'country', re: /\bcountry\b|country region|country territory/ },
  { key: 'state', re: /\bstate\b|province|\bregion\b|county/ },
  { key: 'location', re: /^(current )?location( city)?$|where are you (currently )?(based|located)|current city/ },
  { key: 'portfolio', re: /portfolio|personal (web)?site|^website$|^web site$|^url$|homepage|^other website|personal url/ },
  { key: 'skills', re: /^skills?$|technical skills|key skills|your skills/ },
];

const AUTOCOMPLETE: Record<string, FieldKey> = {
  'given-name': 'firstName',
  'family-name': 'lastName',
  name: 'fullName',
  nickname: 'preferredName',
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'tel-country-code': 'phoneCountryCode',
  'address-line1': 'addressLine1',
  'street-address': 'addressLine1',
  'address-line2': 'addressLine2',
  'address-level2': 'city',
  'address-level1': 'state',
  'postal-code': 'postalCode',
  country: 'country',
  'country-name': 'country',
  organization: 'company',
  'organization-title': 'jobTitle',
};

function isDateLike(el: HTMLElement, widget: Widget, label: string, attrs: string, placeholder: string): boolean {
  if (widget === 'date' || widget === 'month') return true;
  if (/\bdate\b/.test(attrs)) return true;
  if (/\b(mm|yyyy|dd)\b/i.test(placeholder)) return true;
  if (/\b(date|month|year|yyyy|mm)\b|^(from|to)$|^(from|to) |graduat|attended/.test(label)) return true;
  return false;
}

function datePartOf(el: HTMLElement, label: string, attrs: string, placeholder: string, widget: Widget): DatePart {
  if (widget === 'date' || widget === 'month') return 'full';
  const s = `${attrs} ${label}`;
  if (/date section month|\bmonth\b/.test(s) || /^mm$/i.test(placeholder.trim())) return 'month';
  if (/date section year|\byear\b|attended/.test(s) || /^(yyyy|yy)$/i.test(placeholder.trim())) return 'year';
  if (el instanceof HTMLSelectElement) {
    const opts = [...el.options].map((o) => o.text);
    if (opts.filter((o) => /^(19|20)\d\d$/.test(o.trim())).length >= 5) return 'year';
    if (opts.some((o) => /^(jan|feb|mar)/i.test(o.trim()))) return 'month';
  }
  return 'full';
}

function dateKey(label: string, attrs: string, kind: SectionKind): 'startDate' | 'endDate' | null {
  const s = `${label} ${attrs}`;
  if (/\b(end|to|until|finish|completion|graduat\w*|last year attended|expected|date to)\b/.test(s)) return 'endDate';
  if (/\b(start|from|begin|first year attended|date from|commence)\b/.test(s)) return 'startDate';
  if (kind === 'education' && /\byear\b/.test(s)) return 'endDate';
  return null;
}

export function looksLikeQuestion(label: string): boolean {
  return /\?/.test(label) || label.split(' ').length > 9;
}

export function classify(el: HTMLElement, widget: Widget): Field {
  const label = getLabel(el);
  const labelN = label.toLowerCase();
  const section = sectionOf(el).kind;
  const placeholder = el.getAttribute('placeholder') ?? '';
  const attrs = splitIdentifier(
    [el.getAttribute('name'), el.id, el.getAttribute('data-automation-id')].filter(Boolean).join(' '),
  );
  const question = looksLikeQuestion(label);
  const field: Field = {
    el,
    widget,
    label: label || placeholder || attrs,
    required: isRequired(el),
    section,
    key: null,
    question,
    hint: `${placeholder} ${labelN}`,
  };

  if (widget === 'file') {
    field.key = 'resume';
    return field;
  }

  // Date controls inside work/education sections, or explicit graduation dates.
  if (isDateLike(el, widget, labelN, attrs, placeholder) && !question) {
    const kind: SectionKind = section === 'work' || section === 'education' ? section : /graduat/.test(labelN) ? 'education' : 'none';
    const k = kind !== 'none' ? dateKey(labelN, attrs, kind) : null;
    if (k) {
      field.key = k;
      field.entryKind = kind as 'work' | 'education';
      field.datePart = datePartOf(el, labelN, attrs, placeholder, widget);
      return field;
    }
  }

  if (!question) {
    const ac = (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).pop() ?? '';
    let key: FieldKey | null = AUTOCOMPLETE[ac] ?? null;
    if (!key) key = matchRules(labelN, section);
    if (!key && !labelN) key = matchRules(`${attrs} ${placeholder.toLowerCase()}`.trim(), section);
    if (!key && labelN && /[a-z]/.test(attrs)) key = matchRules(attrs, section, true);
    if (key === 'city' && section === 'work') key = 'workLocation';
    if (key === 'location' && section === 'work') key = 'workLocation';
    if (key === 'current' && widget !== 'checkbox') key = null;
    if (key === 'skills' && section === 'work') key = null;
    field.key = key;
  }

  if (field.key && EDU_KEYS.has(field.key)) field.entryKind = 'education';
  if (field.key && WORK_KEYS.has(field.key)) field.entryKind = 'work';
  if (field.key === 'current' && section === 'education') field.key = null; // "currently attending": leave to user
  return field;
}

/** Labels that resemble profile fields but must never be filled from the profile. */
const IGNORE = /device type|phone type|\bextension\b|middle name|salutation|\bprefix\b|\bsuffix\b|referr|recruiter|employee id|desired|salary|notice period|emergency/;

function matchRules(s: string, section: SectionKind, attrsOnly = false): FieldKey | null {
  if (!s || IGNORE.test(s)) return null;
  for (const r of RULES) {
    if (!r.re.test(s)) continue;
    if (r.kinds && !r.kinds.includes(section)) {
      if (r.anywhere && r.anywhere.test(s)) return r.key;
      continue;
    }
    // Attribute-only matches are weak; skip the most ambiguous ones.
    if (attrsOnly && (r.key === 'state' || r.key === 'portfolio' || r.key === 'location')) continue;
    return r.key;
  }
  return null;
}

/** All fillable, visible controls in the document (radio buttons grouped). */
export function collectFields(root: ParentNode = document): Field[] {
  const out: Field[] = [];
  const seenRadioGroups = new Set<string>();
  for (const node of root.querySelectorAll<HTMLElement>(CANDIDATES)) {
    if (node.closest('[role="listbox"], [role="menu"], [data-jobfill-ui]')) continue;
    const widget = detectWidget(node);
    if (!widget) continue;
    if ((node as HTMLInputElement).disabled) continue;
    if (widget !== 'file' && !isVisible(node)) {
      // Custom radios/checkboxes often hide the real input behind a styled label.
      if (!(widget === 'radio' || widget === 'checkbox') || !isVisible(node.parentElement ?? node)) continue;
    }
    if (widget === 'file' && !isVisible(node) && !isVisible(node.parentElement ?? node)) {
      // Hidden file inputs still matter (attach-button pattern), keep them.
    }
    if (widget === 'radio') {
      const input = node as HTMLInputElement;
      const group = radioGroup(input);
      const gid = group.id;
      if (seenRadioGroups.has(gid)) continue;
      seenRadioGroups.add(gid);
      out.push({
        el: group.container ?? input,
        widget: 'radio',
        label: group.question,
        required: group.radios.some((r) => r.required) || /\*/.test(group.rawQuestion) || group.container?.getAttribute('aria-required') === 'true',
        section: sectionOf(input).kind,
        key: null,
        question: true,
        radios: group.radios,
        hint: '',
      });
      continue;
    }
    out.push(classify(node, widget));
  }
  return out;
}

function radioGroup(input: HTMLInputElement): { id: string; radios: HTMLInputElement[]; question: string; rawQuestion: string; container: HTMLElement | null } {
  const container =
    (input.closest('[role="radiogroup"], fieldset') as HTMLElement | null) ?? null;
  let radios: HTMLInputElement[];
  if (input.name) {
    radios = [...(input.form ?? document).querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(input.name)}"]`)];
  } else if (container) {
    radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  } else radios = [input];
  let raw = '';
  if (container) {
    const lb = container.getAttribute('aria-labelledby');
    if (lb) raw = lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    if (!raw) raw = container.getAttribute('aria-label') ?? '';
    if (!raw) raw = container.querySelector('legend')?.textContent ?? '';
  }
  if (!raw) {
    // Text immediately before the first radio's wrapper.
    let n: Element | null = radios[0].parentElement;
    for (let i = 0; n && i < 4 && !raw; i++, n = n.parentElement) {
      const lbl = n.querySelector(':scope > label:not(:has(input)), :scope > legend, :scope > p, :scope > div > label:not(:has(input))');
      if (lbl && !lbl.contains(radios[0]) && !radios.some((r) => lbl.contains(r))) raw = lbl.textContent ?? '';
    }
  }
  raw = raw.replace(/\s+/g, ' ').trim();
  return {
    id: input.name || container?.id || raw || Math.random().toString(),
    radios,
    question: raw.replace(/\*/g, '').trim(),
    rawQuestion: raw,
    container,
  };
}

export function radioLabel(r: HTMLInputElement): string {
  return rawLabel(r).replace(/\s+/g, ' ').trim() || r.value;
}
