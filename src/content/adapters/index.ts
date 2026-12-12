import { isVisible, text } from '../engine/dom';
import { sectionOf } from '../engine/labels';

export type EntryKind = 'work' | 'education';

export interface Adapter {
  name: 'Workday' | 'Greenhouse' | 'Generic';
  /** Container of one repeated work/education entry, if the portal marks it explicitly. */
  blockRoot(el: HTMLElement, kind: EntryKind): HTMLElement | null;
  /** The control that adds another work/education entry. */
  findAddButton(kind: EntryKind): HTMLElement | null;
}

const KIND_WORDS: Record<EntryKind, RegExp> = {
  work: /work experience|experience|employment|employer|position|job|internship/i,
  education: /education|school|degree|universit|college/i,
};

const ADD_TEXT = /^\+?\s*add\b(\s+(another|more|new|an?))?(\s+[\w ]{0,30})?\s*\+?$/i;

/** Shared add-button finder: an "Add"/"Add another" control whose label or section names the kind. */
export function genericAddButton(kind: EntryKind, extra: (b: HTMLElement) => boolean = () => false): HTMLElement | null {
  const other: EntryKind = kind === 'work' ? 'education' : 'work';
  const buttons = [...document.querySelectorAll<HTMLElement>('button, [role="button"], a[href="#"], a:not([href])')].filter(
    (b) => isVisible(b) && !(b as HTMLButtonElement).disabled && !b.closest('[data-jobfill-ui]'),
  );
  const hits = buttons.filter((b) => {
    const t = text(b);
    const aria = b.getAttribute('aria-label') ?? '';
    if (!ADD_TEXT.test(t) && !ADD_TEXT.test(aria) && !extra(b)) return false;
    const own = `${t} ${aria}`;
    if (KIND_WORDS[kind].test(own.replace(/^\+?\s*add( another)?/i, ''))) return true;
    if (KIND_WORDS[other].test(own.replace(/^\+?\s*add( another)?/i, ''))) return false;
    return sectionOf(b).kind === kind;
  });
  return hits.length ? hits[hits.length - 1] : null;
}

function ancestorMatching(el: HTMLElement, test: (n: HTMLElement) => boolean): HTMLElement | null {
  for (let n: HTMLElement | null = el.parentElement; n && n !== document.body; n = n.parentElement) if (test(n)) return n;
  return null;
}

export const workdayAdapter: Adapter = {
  name: 'Workday',
  blockRoot(el, kind) {
    const re = kind === 'work' ? /^workExperience-\d+$/ : /^education-\d+$/;
    const labelRe = kind === 'work' ? /^work experience \d+/i : /^education \d+/i;
    return ancestorMatching(el, (n) => {
      for (const attr of ['data-automation-id', 'data-fkit-id', 'id']) {
        const v = n.getAttribute(attr);
        if (v && re.test(v)) return true;
      }
      if (n.getAttribute('role') === 'group') {
        const lb = n.getAttribute('aria-labelledby');
        const t = lb ? text(document.getElementById(lb.split(' ')[0])) : n.getAttribute('aria-label') ?? '';
        if (labelRe.test(t)) return true;
      }
      return false;
    });
  },
  findAddButton(kind) {
    return genericAddButton(kind, (b) => /^add(-button| another)?$/i.test(b.getAttribute('data-automation-id') ?? ''));
  },
};

export const greenhouseAdapter: Adapter = {
  name: 'Greenhouse',
  blockRoot(el, kind) {
    const cls = kind === 'work' ? /(^|\s)(employment|experience)(--|__|-)?(container|item|block|entry|group)?/ : /(^|\s)education(--|__|-)?(container|item|block|entry|group)?/;
    return ancestorMatching(el, (n) => n.matches('fieldset, div, section') && cls.test(n.className) && !/section/.test(n.className));
  },
  findAddButton(kind) {
    return genericAddButton(kind);
  },
};

export const genericAdapter: Adapter = {
  name: 'Generic',
  blockRoot: () => null,
  findAddButton: (kind) => genericAddButton(kind),
};

export function detectAdapter(loc: Location = location, doc: Document = document): Adapter {
  const host = loc.hostname;
  if (/myworkdayjobs\.com$|myworkdaysite\.com$|\.workday\.com$/.test(host)) return workdayAdapter;
  if (doc.querySelector('[data-automation-id="applyFlowPage"], [data-automation-id^="bottom-navigation-"], [data-automation-id="jobPostingPage"]')) {
    return workdayAdapter;
  }
  if (/(^|\.)greenhouse\.io$/.test(host)) return greenhouseAdapter;
  if (doc.querySelector('#application-form, #application_form, form[action*="greenhouse"], #grnhse_app')) return greenhouseAdapter;
  return genericAdapter;
}
