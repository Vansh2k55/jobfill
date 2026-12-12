import type { Adapter, EntryKind } from '../adapters';
import type { Education, Experience, FillSummary, Profile, SavedAnswer, SummaryItem } from '../../shared/types';
import { lookupAnswer } from './answers';
import { domSettled, isVisible, realClick, waitFor } from './dom';
import { fillMultiCombobox, fillWidget, readValue, setCheckbox, type FillResult } from './fillers';
import { collectFields, type Field } from './matcher';
import {
  countryCandidates,
  degreeCandidates,
  formatDateForText,
  monthCandidates,
  normalize,
  parseYearMonth,
  sameOrg,
  similarity,
} from './text';

// ------------------------------------------------------------------ edit tracking (page-lifetime)

/** Fingerprint per element, so an edit survives React re-mounting the element. */
const fpOf = new WeakMap<Element, string>();
/** Fingerprints of fields the user changed by hand: never touched again on this page. */
const userEdited = new Set<string>();

function onUserInput(e: Event) {
  if (!e.isTrusted) return;
  const t = e.target as HTMLElement | null;
  if (!t) return;
  const fp = fpOf.get(t);
  if (fp) userEdited.add(fp);
}
document.addEventListener('input', onUserInput, true);
document.addEventListener('change', onUserInput, true);

// ------------------------------------------------------------------ blocks

interface Block {
  kind: EntryKind;
  root: HTMLElement;
  fields: Field[];
  /** Profile entry index, or -1 for an entry that isn't in the profile. */
  entry: number;
  ordinal: number;
}

const ANCHOR: Record<EntryKind, Array<Field['key']>> = { work: ['company', 'jobTitle'], education: ['school', 'degree'] };

function climb(el: HTMLElement, others: HTMLElement[]): HTMLElement {
  let n = el;
  while (n.parentElement && n.parentElement !== document.body && !others.some((o) => n.parentElement!.contains(o))) n = n.parentElement;
  return n;
}

function computeBlocks(fields: Field[], kind: EntryKind, adapter: Adapter): Array<{ root: HTMLElement; fields: Field[] }> {
  const kf = fields.filter((f) => f.entryKind === kind);
  if (!kf.length) return [];
  const anchorKey = ANCHOR[kind].find((k) => kf.some((f) => f.key === k));
  const anchors = kf.filter((f) => f.key === anchorKey).map((f) => f.el);

  // Adapter-provided roots, accepted only if each holds a single anchor.
  const adapterRoots = new Map<HTMLElement, Field[]>();
  let adapterOk = true;
  for (const f of kf) {
    const r = adapter.blockRoot(f.el, kind);
    if (!r) {
      adapterOk = false;
      break;
    }
    if (!adapterRoots.has(r)) adapterRoots.set(r, []);
    adapterRoots.get(r)!.push(f);
  }
  if (adapterOk && [...adapterRoots.keys()].every((r) => anchors.filter((a) => r.contains(a)).length <= 1)) {
    return sortByDoc([...adapterRoots.entries()].map(([root, fs]) => ({ root, fields: fs })));
  }

  if (anchors.length <= 1) return [{ root: anchors[0] ? climb(anchors[0], []) : document.body, fields: kf }];
  const roots = anchors.map((a) => climb(a, anchors.filter((o) => o !== a)));
  const groups = roots.map((root) => ({ root, fields: [] as Field[] }));
  for (const f of kf) {
    let g = groups.find((x) => x.root.contains(f.el));
    if (!g) {
      // Field outside every root: attach to the closest preceding block.
      g = [...groups].reverse().find((x) => x.root.compareDocumentPosition(f.el) & Node.DOCUMENT_POSITION_FOLLOWING) ?? groups[0];
    }
    g.fields.push(f);
  }
  return sortByDoc(groups);
}

function sortByDoc<T extends { root: HTMLElement }>(xs: T[]): T[] {
  return xs.sort((a, b) => (a.root.compareDocumentPosition(b.root) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function fieldValue(fields: Field[], key: Field['key']): string {
  const f = fields.find((x) => x.key === key);
  return f ? readValue(f) : '';
}

/** Match existing blocks to profile entries so re-running never duplicates an entry. */
function assignEntries(raw: Array<{ root: HTMLElement; fields: Field[] }>, kind: EntryKind, profile: Profile): Block[] {
  const entries: Array<Experience | Education> = kind === 'work' ? profile.experience : profile.education;
  const used = new Set<number>();
  const blocks: Block[] = raw.map((b, i) => ({ kind, root: b.root, fields: b.fields, entry: -2, ordinal: i + 1 }));

  for (const b of blocks) {
    const [primary, secondary] = kind === 'work'
      ? [fieldValue(b.fields, 'company'), fieldValue(b.fields, 'jobTitle')]
      : [fieldValue(b.fields, 'school'), fieldValue(b.fields, 'degree')];
    if (!primary && !secondary) continue; // empty block: assigned below
    let idx = -1;
    entries.forEach((e, i) => {
      if (idx >= 0 || used.has(i)) return;
      const ePrimary = kind === 'work' ? (e as Experience).company : (e as Education).school;
      const eSecondary = kind === 'work' ? (e as Experience).title : (e as Education).degree;
      const primaryOk = primary ? sameOrg(primary, ePrimary) : false;
      const secondaryOk = secondary ? similarity(secondary, eSecondary) >= 0.6 || normalize(secondary) === normalize(eSecondary) : true;
      const sameOrgCount = entries.filter((x, j) => !used.has(j) && sameOrg(primary, kind === 'work' ? (x as Experience).company : (x as Education).school)).length;
      if (primaryOk && (secondaryOk || sameOrgCount === 1)) idx = i;
      else if (!primary && secondary && similarity(secondary, eSecondary) >= 0.8) idx = i;
    });
    if (idx >= 0) {
      used.add(idx);
      b.entry = idx;
    } else b.entry = -1;
  }
  for (const b of blocks) {
    if (b.entry !== -2) continue;
    const next = entries.findIndex((e, i) => !used.has(i) && hasContent(e, kind));
    if (next >= 0) {
      used.add(next);
      b.entry = next;
    } else b.entry = -1;
  }
  return blocks;
}

function hasContent(e: Experience | Education, kind: EntryKind): boolean {
  return kind === 'work' ? !!((e as Experience).company || (e as Experience).title) : !!(e as Education).school;
}

// ------------------------------------------------------------------ values

interface Desired {
  /** Option texts to match against, in preference order. */
  options: string[];
  /** Value for free-text inputs. */
  text: string;
  /** Query to type into a searchable combobox. */
  query?: string;
  /** Multi-select values (skills). */
  multi?: string[];
  note?: string;
}

function gpaText(e: Education, field: Field, hasScaleField: boolean): Desired | null {
  if (!e.gpa) return null;
  const scale = e.gpaScale.trim();
  if (field.widget === 'number' || hasScaleField || !scale || /^4(\.0+)?$/.test(scale)) {
    const note = field.widget === 'number' && scale && !/^4(\.0+)?$/.test(scale) ? `Entered ${e.gpa} (your scale is ${scale}) — check the expected scale` : undefined;
    return { options: [e.gpa], text: e.gpa, note };
  }
  return { options: [`${e.gpa}/${scale}`, e.gpa], text: `${e.gpa}/${scale}` };
}

function dateDesired(ym: string, field: Field): Desired | null {
  const p = parseYearMonth(ym);
  if (!p) return null;
  const part = field.datePart ?? 'full';
  if (field.widget === 'date') return { options: [], text: `${p.year}-${p.month}-01` };
  if (field.widget === 'month') return { options: [], text: `${p.year}-${p.month}` };
  if (['select', 'listbox', 'combobox'].includes(field.widget)) {
    if (part === 'year') return { options: [p.year], text: p.year };
    if (part === 'month') return { options: monthCandidates(ym), text: p.month, query: '' };
    return { options: [`${p.month}/${p.year}`], text: `${p.month}/${p.year}` };
  }
  return { options: [], text: formatDateForText(ym, part, field.hint) };
}

function desiredFor(field: Field, entry: Experience | Education | null, ctx: RunCtx): Desired | null | 'skip' {
  const p = ctx.profile;
  const t = (v: string | undefined): Desired | null => (v && v.trim() ? { options: [v], text: v } : null);
  const home = [p.address.city, p.address.state, p.address.country].filter(Boolean);
  switch (field.key) {
    case 'firstName': return t(p.firstName);
    case 'lastName': return t(p.lastName);
    case 'preferredName': return t(p.preferredName);
    case 'fullName': return t([p.firstName, p.lastName].filter(Boolean).join(' '));
    case 'email': return t(p.email);
    case 'phone': {
      if (!p.phone) return null;
      const full = ctx.hasCountryCodeField || !p.phoneCountryCode ? p.phone : `${p.phoneCountryCode} ${p.phone}`;
      return { options: [full], text: full };
    }
    case 'phoneCountryCode': {
      if (!p.phoneCountryCode) return null;
      const cc = p.phoneCountryCode.startsWith('+') ? p.phoneCountryCode : `+${p.phoneCountryCode}`;
      const names = p.address.country ? countryCandidates(p.address.country) : [];
      return { options: [...names.map((n) => `${n} (${cc})`), ...names.map((n) => `${n} ${cc}`), ...names, cc], text: cc, query: names[0] ?? cc };
    }
    case 'addressLine1': return t(p.address.line1);
    case 'addressLine2': return t(p.address.line2);
    case 'city': return home.length ? { options: [home.join(', '), home.slice(0, 2).join(', '), p.address.city], text: p.address.city, query: p.address.city } : null;
    case 'state': return t(p.address.state);
    case 'postalCode': return t(p.address.postalCode);
    case 'country': return p.address.country ? { options: countryCandidates(p.address.country), text: p.address.country } : null;
    case 'location':
      return home.length
        ? { options: [home.join(', '), home.slice(0, 2).join(', '), `${p.address.city}, ${p.address.country}`, p.address.city], text: home.join(', '), query: p.address.city }
        : null;
    case 'linkedin': return t(p.links.linkedin);
    case 'github': return t(p.links.github);
    case 'portfolio': return t(p.links.portfolio);
    case 'skills': return p.skills.length ? { options: [], text: p.skills.join(', '), multi: p.skills } : null;
    case 'resume': return null;
  }
  if (!entry) return null;
  if (field.entryKind === 'education') {
    const e = entry as Education;
    switch (field.key) {
      case 'school': return t(e.school);
      case 'degree': return e.degree || e.degreeLevel ? { options: degreeCandidates(e.degree, e.degreeLevel), text: e.degree, query: e.degree } : null;
      case 'fieldOfStudy': return t(e.fieldOfStudy);
      case 'gpa': return gpaText(e, field, ctx.hasScaleField);
      case 'gpaScale': return t(e.gpaScale);
      case 'startDate': return dateDesired(e.startDate, field);
      case 'endDate': return dateDesired(e.endDate, field);
    }
    return null;
  }
  const w = entry as Experience;
  switch (field.key) {
    case 'company': return t(w.company);
    case 'jobTitle': return t(w.title);
    case 'workLocation': return w.location ? { options: [w.location, w.location.split(',')[0]], text: w.location, query: w.location.split(',')[0] } : null;
    case 'description': return t(w.description);
    case 'startDate': return dateDesired(w.startDate, field);
    case 'endDate': return w.current ? 'skip' : dateDesired(w.endDate, field);
    case 'current': return 'skip'; // handled separately
  }
  return null;
}

// ------------------------------------------------------------------ run

interface RunCtx {
  profile: Profile;
  answers: SavedAnswer[];
  adapter: Adapter;
  hasCountryCodeField: boolean;
  hasScaleField: boolean;
}

export interface Registry {
  elements: Map<string, HTMLElement>;
  labels: Map<string, string>;
}

export const registry: Registry = { elements: new Map(), labels: new Map() };
let itemCounter = 0;

class SummaryBuilder {
  filled = new Map<string, SummaryItem>();
  attention = new Map<string, SummaryItem>();
  kept = 0;
  item(fp: string, el: HTMLElement, label: string): SummaryItem {
    const id = `jf${++itemCounter}`;
    registry.elements.set(id, el);
    registry.labels.set(id, label);
    return { id, label };
  }
  ok(fp: string, el: HTMLElement, label: string, value: string) {
    this.attention.delete(fp);
    this.filled.set(fp, { ...this.item(fp, el, label), value });
  }
  flag(fp: string, el: HTMLElement, label: string, reason: string) {
    this.filled.delete(fp);
    this.attention.set(fp, { ...this.item(fp, el, label), reason });
  }
}

function shortLabel(s: string): string {
  return s.length > 90 ? `${s.slice(0, 87)}…` : s;
}

function blockLabel(b: Block): string {
  return `${b.kind === 'work' ? 'Work Experience' : 'Education'} ${b.ordinal}`;
}

export async function runFill(profile: Profile, answers: SavedAnswer[], adapter: Adapter): Promise<FillSummary> {
  const s = new SummaryBuilder();
  const processed = new Set<string>();
  const addFailed: Record<EntryKind, boolean> = { work: false, education: false };

  for (let pass = 0; pass < 40; pass++) {
    const fields = collectFields();
    const ctx: RunCtx = {
      profile,
      answers,
      adapter,
      hasCountryCodeField: fields.some((f) => f.key === 'phoneCountryCode'),
      hasScaleField: fields.some((f) => f.key === 'gpaScale'),
    };
    const blocks: Record<EntryKind, Block[]> = {
      work: assignEntries(computeBlocks(fields, 'work', adapter), 'work', profile),
      education: assignEntries(computeBlocks(fields, 'education', adapter), 'education', profile),
    };
    const blockOf = new Map<HTMLElement, Block>();
    for (const b of [...blocks.work, ...blocks.education]) for (const f of b.fields) blockOf.set(f.el, b);

    const tasks = fields
      .map((f) => ({ f, b: blockOf.get(f.el) ?? null, fp: fingerprint(f, blockOf.get(f.el) ?? null, profile) }))
      .filter((t) => !processed.has(t.fp));
    // "I currently work here" first: it changes which date fields exist.
    tasks.sort((a, b) => Number(b.f.key === 'current') - Number(a.f.key === 'current'));

    if (!tasks.length) {
      const kind = (['work', 'education'] as EntryKind[]).find((k) => !addFailed[k] && pendingEntries(k, blocks[k], profile) > 0);
      if (!kind) {
        for (const k of ['work', 'education'] as EntryKind[]) reportForeign(blocks[k], s);
        break;
      }
      const res = await addBlock(kind, blocks[kind].length, adapter);
      if (res !== 'ok') {
        addFailed[kind] = true;
        // No section for this kind on this step (e.g. Workday "My Information"): nothing to report.
        if (res === 'no-button' && !blocks[kind].length) continue;
        const n = pendingEntries(kind, blocks[kind], profile);
        const where = document.body;
        s.flag(`add:${kind}`, blocks[kind].at(-1)?.root ?? where, kind === 'work' ? 'Work Experience' : 'Education',
          `${n} more ${kind === 'work' ? 'experience' : 'education'} entr${n === 1 ? 'y' : 'ies'} from your profile could not be added automatically`);
      }
      continue;
    }

    for (const t of tasks) {
      if (!t.f.el.isConnected) break; // DOM changed: re-collect
      processed.add(t.fp);
      await handleField(t.f, t.b, t.fp, ctx, s);
    }
    await domSettled(120, 1500);
  }

  return {
    adapter: adapter.name,
    filled: [...s.filled.values()],
    attention: [...s.attention.values()],
    kept: s.kept,
    url: location.href,
  };
}

function reportForeign(blocks: Block[], s: SummaryBuilder) {
  for (const b of blocks) {
    if (b.entry !== -1) continue;
    const name = fieldValue(b.fields, b.kind === 'work' ? 'company' : 'school') || fieldValue(b.fields, b.kind === 'work' ? 'jobTitle' : 'degree');
    if (!name) continue;
    s.flag(`foreign:${b.kind}:${normalize(name)}`, b.fields[0]?.el ?? b.root, blockLabel(b), `“${name}” is not in your profile — review or remove this entry`);
  }
}

function pendingEntries(kind: EntryKind, blocks: Block[], profile: Profile): number {
  const entries = kind === 'work' ? profile.experience : profile.education;
  const total = entries.filter((e) => hasContent(e, kind)).length;
  const covered = new Set(blocks.filter((b) => b.entry >= 0).map((b) => b.entry)).size;
  // Never add while an unassigned empty block is still on the page.
  if (blocks.some((b) => b.entry === -2)) return 0;
  return total - covered;
}

async function addBlock(kind: EntryKind, before: number, adapter: Adapter): Promise<'ok' | 'no-button' | 'failed'> {
  const btn = adapter.findAddButton(kind);
  if (!btn) return 'no-button';
  realClick(btn);
  const grew = await waitFor(() => computeBlocks(collectFields(), kind, adapter).length > before, 5000, 100);
  await domSettled(150, 1500);
  return grew ? 'ok' : 'failed';
}

function fingerprint(f: Field, b: Block | null, profile: Profile): string {
  if (b) {
    const entries = b.kind === 'work' ? profile.experience : profile.education;
    const id = b.entry >= 0 ? entries[b.entry].id : `block${b.ordinal}`;
    return `${b.kind}:${id}:${f.key}:${f.datePart ?? ''}`;
  }
  if (f.key) return `${f.key}:${f.datePart ?? ''}:${f.key === 'resume' ? normalize(f.label) : ''}`;
  return `q:${normalize(f.label)}:${f.widget}`;
}

async function handleField(f: Field, b: Block | null, fp: string, ctx: RunCtx, s: SummaryBuilder): Promise<void> {
  fpOf.set(f.el, fp);
  f.radios?.forEach((r) => fpOf.set(r, fp));
  const label = shortLabel(b ? `${blockLabel(b)} · ${f.label}` : f.label);
  const current = readValue(f);

  // ---- file inputs: always manual
  if (f.widget === 'file') {
    if (current) return;
    if (f.key === 'resume' || f.required) s.flag(fp, attachTarget(f.el), f.label || 'File upload', 'Attach this file yourself');
    return;
  }

  // ---- user edits always win
  if (userEdited.has(fp)) {
    s.kept++;
    return;
  }

  // ---- repeated-section fields
  if (b) {
    if (b.entry < 0) return; // foreign or surplus block: reported separately
    const entries: Array<Experience | Education> = b.kind === 'work' ? ctx.profile.experience : ctx.profile.education;
    const entry = entries[b.entry];
    if (f.key === 'current') {
      const want = (entry as Experience).current === true;
      if (want && !current) {
        const r = await setCheckbox(f.el as HTMLInputElement, true);
        record(r, f, fp, label, s);
      } else if (want) s.kept++;
      return;
    }
    return fillFromProfile(f, entry, fp, label, current, ctx, s);
  }

  if (f.key && f.entryKind) {
    // Education/work field outside a repeated section ("Current employer", "Graduation date"): most recent entry.
    const entry = f.entryKind === 'work' ? ctx.profile.experience[0] : ctx.profile.education[0];
    if (f.key === 'current') return;
    return fillFromProfile(f, entry ?? null, fp, label, current, ctx, s);
  }
  if (f.key) return fillFromProfile(f, null, fp, label, current, ctx, s);

  // ---- not a profile field: maybe a saved question
  return answerQuestion(f, fp, label, current, ctx, s);
}

async function fillFromProfile(f: Field, entry: Experience | Education | null, fp: string, label: string, current: string, ctx: RunCtx, s: SummaryBuilder) {
  if (f.widget === 'checkbox' || f.widget === 'radio') return; // never tick boxes from guesses
  const d = desiredFor(f, entry, ctx);
  if (d === 'skip') return;
  if (current) {
    if (f.key === 'skills' && f.widget === 'combobox' && d?.multi) {
      // multi-select: add whatever is missing, keep what's there
    } else {
      s.kept++;
      return;
    }
  }
  if (!d) {
    if (f.required) s.flag(fp, f.el, label, 'Not in your profile — fill it in');
    return;
  }
  if (d.multi && f.widget === 'combobox') {
    const { added, missing } = await fillMultiCombobox(f.el as HTMLInputElement, d.multi, f);
    if (added.length) s.ok(fp, f.el, label, added.join(', '));
    if (missing.length) s.flag(`${fp}:missing`, f.el, label, `Not offered by this form: ${missing.join(', ')}`);
    return;
  }
  const r = await fillWidget(f, d.options.length ? d.options : [d.text], d.text, d.query);
  record(r, f, fp, label, s);
  if (r.ok && d.note) s.flag(`${fp}:note`, f.el, label, d.note);
}

async function answerQuestion(f: Field, fp: string, label: string, current: string, ctx: RunCtx, s: SummaryBuilder) {
  if (current) {
    s.kept++;
    return;
  }
  if (f.widget === 'checkbox') {
    if (f.required) s.flag(fp, f.el, label || 'Checkbox', 'Consent or acknowledgement — check it yourself if you agree');
    return;
  }
  if (!f.label) {
    if (f.required) s.flag(fp, f.el, 'Unlabeled required field', 'Fill it in');
    return;
  }
  const found = lookupAnswer(f.label, ctx.answers);
  if (found.kind === 'answer') {
    const r = await fillWidget(f, [found.answer], found.answer, found.answer);
    record(r, f, fp, label, s);
    return;
  }
  if (found.kind === 'review') {
    s.flag(fp, firstEl(f), label, found.reason);
    return;
  }
  if (f.required) s.flag(fp, firstEl(f), label, f.question ? 'No saved answer — answer it yourself' : 'Not in your profile — fill it in');
}

function record(r: FillResult, f: Field, fp: string, label: string, s: SummaryBuilder) {
  if (r.ok) {
    s.ok(fp, firstEl(f), label, r.value);
  } else s.flag(fp, firstEl(f), label, r.reason);
}

function firstEl(f: Field): HTMLElement {
  return f.radios?.[0] ?? f.el;
}

function attachTarget(input: HTMLElement): HTMLElement {
  if (isVisible(input)) return input;
  const container = input.closest('[data-automation-id^="formField"], .field, fieldset, div');
  const btn = container?.querySelector<HTMLElement>('button, [role="button"], label');
  return btn ?? input.parentElement ?? input;
}

/** Bring a summary item's field into view and focus it. */
export function focusItem(id: string): boolean {
  let el = registry.elements.get(id);
  if (!el || !el.isConnected) {
    const label = registry.labels.get(id) ?? '';
    const tail = label.split(' · ').pop() ?? label;
    el = collectFields().find((f) => f.label === tail)?.el;
  }
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setTimeout(() => {
    (el as HTMLElement).focus({ preventScroll: true });
    const prev = el!.style.outline;
    const prevOffset = el!.style.outlineOffset;
    el!.style.outline = '3px solid #f59e0b';
    el!.style.outlineOffset = '2px';
    setTimeout(() => {
      el!.style.outline = prev;
      el!.style.outlineOffset = prevOffset;
    }, 2500);
  }, 250);
  return true;
}

