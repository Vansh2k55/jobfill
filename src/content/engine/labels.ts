import { byIdList, text } from './dom';
import { splitIdentifier } from './text';

const GENERIC_LABEL = /^(month|year|day|mm|yyyy|yy|dd|select one|select|search)$/i;

function clean(s: string): string {
  return s
    .replace(/\*/g, ' ')
    .replace(/\(required\)|\brequired\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Text of a label element without the text of controls nested inside it. */
function labelText(label: Element): string {
  const clone = label.cloneNode(true) as Element;
  clone.querySelectorAll('input, select, textarea, button, [role="listbox"]').forEach((n) => n.remove());
  return text(clone);
}

/** Raw (uncleaned) label, used for both display and the "*" required marker. */
export function rawLabel(el: HTMLElement): string {
  const doc = el.ownerDocument;
  const parts: string[] = [];

  const labelledBy = byIdList(el.getAttribute('aria-labelledby'), doc).filter((n) => n !== el && !n.contains(el));
  if (labelledBy.length) parts.push(labelledBy.map(labelText).join(' '));

  if (!parts.length) {
    const aria = el.getAttribute('aria-label');
    if (aria) parts.push(aria);
  }
  if (!parts.length && el.id) {
    const lbl = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl) parts.push(labelText(lbl));
  }
  if (!parts.length) {
    const wrap = el.closest('label');
    if (wrap) parts.push(labelText(wrap));
  }

  let label = parts.join(' ').trim();

  // "Month"/"Year" sub-inputs: prefix the group's label, e.g. "From Month".
  if (!label || GENERIC_LABEL.test(clean(label))) {
    const group = groupLabel(el);
    if (group) label = `${group} ${label}`.trim();
  }
  if (!label) label = el.getAttribute('title') ?? '';
  return label;
}

export function getLabel(el: HTMLElement): string {
  return clean(rawLabel(el));
}

/** Label of the surrounding field container (Workday formField, fieldset legend, role=group). */
export function groupLabel(el: HTMLElement): string {
  let node: HTMLElement | null = el.parentElement;
  for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    if (node.matches('fieldset')) {
      const legend = node.querySelector(':scope > legend');
      if (legend) return text(legend);
    }
    if (node.matches('[role="group"], [role="radiogroup"]')) {
      const lb = byIdList(node.getAttribute('aria-labelledby'), el.ownerDocument);
      if (lb.length) return lb.map(labelText).join(' ');
      const aria = node.getAttribute('aria-label');
      if (aria) return aria;
    }
    const aid = node.getAttribute('data-automation-id') ?? '';
    if (aid.startsWith('formField')) {
      const lbl = node.querySelector('label, legend');
      if (lbl && !lbl.contains(el)) return labelText(lbl);
    }
    // A small container with exactly one label-ish element and few controls.
    const controls = node.querySelectorAll('input, select, textarea, button[aria-haspopup]');
    if (controls.length > 4) break;
    const lbl = node.querySelector(':scope > label, :scope > legend, :scope > .label, :scope > [class*="label"]');
    if (lbl && !lbl.contains(el)) return labelText(lbl);
  }
  return '';
}

export function isRequired(el: HTMLElement): boolean {
  if ((el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true') return true;
  const container = el.closest('[data-automation-id^="formField"], fieldset, [role="group"], [role="radiogroup"]');
  if (container?.getAttribute('aria-required') === 'true') return true;
  return /\*/.test(rawLabel(el)) || /\*/.test(groupLabel(el));
}

export type SectionKind = 'work' | 'education' | 'address' | 'none';

const KIND_PATTERNS: Array<[SectionKind, RegExp]> = [
  ['work', /\bwork experience\b|\bemployment\b|\bemployer\b|\bwork history\b|\bjob history\b|\bprofessional experience\b|\binternships?\b|^experience\b/],
  ['education', /\beducation\b|\bacademic\b|\bschools?\b|\buniversity\b|\bcollege\b|\bqualifications?\b/],
  ['address', /\baddress\b|\bcontact information\b|\bpersonal (information|details)\b|\bmy information\b/],
];

function kindOf(s: string): SectionKind {
  const n = s.toLowerCase().replace(/\s+/g, ' ').trim();
  for (const [kind, re] of KIND_PATTERNS) if (re.test(n)) return kind;
  return 'none';
}

const HEADING = 'h1, h2, h3, h4, h5, h6, [role="heading"], legend';

/** Texts describing an ancestor: aria labels, automation ids, legend, and headings just before it. */
function describeAncestor(node: HTMLElement): string[] {
  const out: string[] = [];
  const aria = node.getAttribute('aria-label');
  if (aria && node.matches('[role="group"], [role="region"], section, fieldset, form, [role="form"]')) out.push(aria);
  const lb = node.getAttribute('aria-labelledby');
  if (lb && node.matches('[role="group"], [role="region"], section, fieldset, [role="form"]')) {
    out.push(byIdList(lb, node.ownerDocument).map((e) => text(e)).join(' '));
  }
  const aid = node.getAttribute('data-automation-id');
  if (aid && !aid.startsWith('formField')) out.push(splitIdentifier(aid));
  if (node.matches('fieldset')) {
    const legend = node.querySelector(':scope > legend');
    if (legend) out.push(text(legend));
  }
  const ownHeading = node.querySelector(`:scope > ${HEADING.split(', ').join(', :scope > ')}`);
  if (ownHeading) out.push(text(ownHeading));
  let sib = node.previousElementSibling;
  for (let i = 0; sib && i < 3; i++, sib = sib.previousElementSibling) {
    if (sib.matches(HEADING)) {
      out.push(text(sib));
      break;
    }
    if (sib.matches('input, select, textarea, button') || sib.querySelector('input, select, textarea')) break;
  }
  return out.filter(Boolean);
}

/** Nearest enclosing section kind; nearest ancestor wins so "Education" inside "My Experience" is education. */
export function sectionOf(el: HTMLElement): { kind: SectionKind; text: string } {
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== el.ownerDocument.body) {
    for (const t of describeAncestor(node)) {
      const kind = kindOf(t);
      if (kind !== 'none') return { kind, text: t };
    }
    node = node.parentElement;
  }
  return { kind: 'none', text: '' };
}
