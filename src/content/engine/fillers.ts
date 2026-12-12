import {
  blur,
  focus,
  insertViaCommand,
  isVisible,
  pressKey,
  realClick,
  setNativeValue,
  sleep,
  text,
  typeInto,
  waitFor,
} from './dom';
import { radioLabel, type Field } from './matcher';
import { bestOption, normalize } from './text';

export type FillResult = { ok: true; value: string } | { ok: false; reason: string };

const PLACEHOLDER = /^(select( one| an option)?|choose( one)?|please select|--+|\s*|search|start typing.*)\.{0,3}$/i;

function selectedDisplay(el: HTMLElement): string {
  let node: HTMLElement | null = el.parentElement;
  for (let i = 0; node && i < 4; i++, node = node.parentElement) {
    // Stop before reaching a container that also holds other fields (their pills are not ours).
    const others = [...node.querySelectorAll('input, select, textarea, button[aria-haspopup]')].filter((c) => c !== el);
    if (others.length) break;
    const chips = node.querySelectorAll(
      '[data-automation-id="selectedItem"], [class*="single-value"], [class*="singleValue"], [class*="multi-value__label"], [class*="multiValue"] > div:first-child, [class*="selected-value"]',
    );
    if (chips.length) return [...chips].map((c) => text(c)).filter(Boolean).join(', ');
    if (node.querySelectorAll('input, select, textarea, button[aria-haspopup]').length > 2) break;
  }
  return '';
}

/** What the user currently sees in the field ('' when empty or showing a placeholder). */
export function readValue(field: Field): string {
  const el = field.el;
  switch (field.widget) {
    case 'select': {
      const s = el as HTMLSelectElement;
      const opt = s.selectedOptions[0];
      if (!opt || (!opt.value && PLACEHOLDER.test(opt.text.trim())) || PLACEHOLDER.test(opt.text.trim())) return '';
      return opt.text.trim();
    }
    case 'checkbox':
      return (el as HTMLInputElement).checked ? 'checked' : '';
    case 'radio': {
      const r = field.radios?.find((x) => x.checked);
      return r ? radioLabel(r) : '';
    }
    case 'listbox': {
      const t = text(el);
      return PLACEHOLDER.test(t) ? '' : t;
    }
    case 'combobox': {
      const shown = selectedDisplay(el);
      if (shown) return shown;
      // Workday search prompts / react-select keep the typed query in the input: not a value.
      if (el.getAttribute('data-automation-id') === 'searchBox' || el.closest('[class*="select__"], [class*="-container"]')) return '';
      return (el as HTMLInputElement).value.trim();
    }
    case 'file':
      return (el as HTMLInputElement).files?.length ? (el as HTMLInputElement).files![0].name : '';
    default:
      return ((el as HTMLInputElement).value ?? '').trim();
  }
}

export async function fillText(el: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<FillResult> {
  typeInto(el, value);
  blur(el);
  await sleep(30);
  if (el.isConnected && el.value !== value) {
    // Framework rejected or reverted the change: retry like a paste.
    insertViaCommand(el, value);
    blur(el);
    await sleep(30);
  }
  if (!el.isConnected) return { ok: true, value };
  return el.value === value ? { ok: true, value } : { ok: false, reason: 'The page did not accept the value' };
}

export async function fillSelect(el: HTMLSelectElement, desired: string[]): Promise<FillResult> {
  const opts = [...el.options].filter((o) => !(o.value === '' && PLACEHOLDER.test(o.text.trim())));
  const m = bestOption(opts.map((o) => o.text), desired);
  if (!m) return { ok: false, reason: `No confident match for “${desired[0]}”` };
  const opt = opts[m.index];
  focus(el);
  setNativeValue(el, opt.value);
  opt.selected = true;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  blur(el);
  await sleep(20);
  return el.value === opt.value ? { ok: true, value: opt.text.trim() } : { ok: false, reason: 'The page did not accept the selection' };
}

const NO_RESULTS = /^\s*(no (items|options|results|matches)( found)?|nothing found)\.?\s*$/i;

function visibleListboxes(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="listbox"]')].filter(isVisible);
}

function optionsIn(listbox: HTMLElement | null): HTMLElement[] {
  const scope: ParentNode = listbox ?? document;
  return [...scope.querySelectorAll<HTMLElement>('[role="option"], [data-automation-id="promptOption"]')].filter(
    (o) => isVisible(o) && o.getAttribute('aria-disabled') !== 'true',
  );
}

function popupFor(trigger: HTMLElement, before: Set<HTMLElement>): HTMLElement | null {
  for (const attr of ['aria-controls', 'aria-owns']) {
    const id = trigger.getAttribute(attr);
    const el = id ? document.getElementById(id) : null;
    if (el && isVisible(el)) return el;
  }
  const fresh = visibleListboxes().filter((l) => !before.has(l) && !l.contains(trigger));
  if (fresh.length) return fresh[fresh.length - 1];
  const open = visibleListboxes().filter((l) => !l.contains(trigger) && optionsIn(l).length);
  return open.length ? open[open.length - 1] : null;
}

/** Option text without decorations such as nested "selected" check marks. */
function optionText(o: HTMLElement): string {
  return (o.getAttribute('aria-label') || text(o)).trim();
}

async function closePopup(trigger: HTMLElement): Promise<void> {
  pressKey(trigger, 'Escape');
  await sleep(50);
}

/** Workday-style dropdown: a button that opens a listbox of options. */
export async function fillListbox(trigger: HTMLElement, desired: string[]): Promise<FillResult> {
  const before = new Set(visibleListboxes());
  realClick(trigger);
  const listbox = await waitFor(() => {
    const p = popupFor(trigger, before);
    return p && optionsIn(p).length ? p : null;
  }, 2500);
  if (!listbox) {
    await closePopup(trigger);
    return { ok: false, reason: 'Could not open the dropdown' };
  }
  const options = optionsIn(listbox);
  const m = bestOption(options.map(optionText), desired);
  if (!m) {
    await closePopup(trigger);
    return { ok: false, reason: `No confident match for “${desired[0]}” — pick it yourself` };
  }
  const chosen = optionText(options[m.index]);
  realClick(options[m.index]);
  await waitFor(() => !isVisible(listbox) || !listbox.isConnected, 1000);
  await sleep(30);
  const shown = text(trigger);
  if (trigger.isConnected && normalize(shown) !== normalize(chosen) && !normalize(shown).includes(normalize(chosen))) {
    return { ok: false, reason: 'The dropdown did not keep the selection' };
  }
  return { ok: true, value: chosen };
}

/**
 * Typeable combobox (react-select, Workday search prompt, ARIA autocomplete).
 * Types a query, waits for (possibly async) options, and clicks the best one.
 */
export async function fillCombobox(input: HTMLInputElement, desired: string[], query: string, field: Field): Promise<FillResult> {
  const isWorkdaySearch = input.getAttribute('data-automation-id') === 'searchBox';
  // Workday prompts return nothing for an empty search, so only react-select style boxes get a 2nd try.
  const attempts = query ? (isWorkdaySearch ? [query] : [query, '']) : [''];
  for (const q of attempts) {
    const before = new Set(visibleListboxes());
    realClick(input);
    focus(input);
    typeInto(input, q);
    if (!q) pressKey(input, 'ArrowDown');
    // Workday prompts search on Enter; react-select would *select* on Enter, so only press it for Workday.
    if (isWorkdaySearch && q) pressKey(input, 'Enter');
    // Async searches often flash "No options" before results arrive: only trust a sustained empty state.
    let emptySince = 0;
    const found = await waitFor<HTMLElement | 'empty'>(() => {
      const p = popupFor(input, before);
      if (p && optionsIn(p).length) return p;
      if (p && NO_RESULTS.test(text(p))) {
        emptySince ||= Date.now();
        if (Date.now() - emptySince > 800) return 'empty';
      } else emptySince = 0;
      return null;
    }, isWorkdaySearch ? 3000 : 2500);
    if (!found || found === 'empty') continue;
    const listbox = found;
    await sleep(120); // let async result lists finish rendering
    const options = optionsIn(listbox);
    const m = bestOption(options.map(optionText), desired);
    if (!m) continue;
    const chosen = optionText(options[m.index]);
    realClick(options[m.index]);
    await sleep(80);
    if (input.isConnected) blur(input);
    await sleep(30);
    const shown = readValue(field);
    if (!input.isConnected || normalize(shown).includes(normalize(chosen)) || normalize(chosen).includes(normalize(shown) || '\u0000')) {
      return { ok: true, value: chosen };
    }
    return { ok: false, reason: 'The selection did not stick' };
  }
  // Leave the box empty rather than with a half-typed query.
  if (input.isConnected) {
    typeInto(input, '');
    await closePopup(input);
    blur(input);
  }
  return { ok: false, reason: `No confident match for “${desired[0] ?? query}” — pick it yourself` };
}

export async function fillMultiCombobox(input: HTMLInputElement, values: string[], field: Field): Promise<{ added: string[]; missing: string[] }> {
  const added: string[] = [];
  const missing: string[] = [];
  const existing = normalize(readValue(field));
  for (const v of values) {
    if (existing.includes(normalize(v))) continue;
    const el = input.isConnected ? input : null;
    if (!el) break;
    const r = await fillCombobox(el, [v], v, field);
    if (r.ok) added.push(r.value);
    else missing.push(v);
  }
  return { added, missing };
}

export async function fillRadio(radios: HTMLInputElement[], desired: string[]): Promise<FillResult> {
  const labels = radios.map(radioLabel);
  const m = bestOption(labels, desired);
  if (!m) return { ok: false, reason: `No option matches “${desired[0]}”` };
  const r = radios[m.index];
  const target = isVisible(r) ? r : ((r.labels?.[0] as HTMLElement | undefined) ?? r);
  realClick(target);
  await sleep(30);
  if (!r.checked) {
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return r.checked ? { ok: true, value: labels[m.index] } : { ok: false, reason: 'Could not select the option' };
}

export async function setCheckbox(el: HTMLInputElement, checked: boolean): Promise<FillResult> {
  if (el.checked === checked) return { ok: true, value: checked ? 'Yes' : 'No' };
  const target = isVisible(el) ? el : ((el.labels?.[0] as HTMLElement | undefined) ?? el);
  realClick(target);
  await sleep(30);
  return el.checked === checked ? { ok: true, value: checked ? 'Yes' : 'No' } : { ok: false, reason: 'Could not toggle the checkbox' };
}

/** Dispatch to the right filler for single-value widgets. */
export async function fillWidget(field: Field, desired: string[], textValue: string, query?: string): Promise<FillResult> {
  const el = field.el;
  switch (field.widget) {
    case 'text':
    case 'textarea':
    case 'number':
    case 'date':
    case 'month':
      return fillText(el as HTMLInputElement, textValue);
    case 'select':
      return fillSelect(el as HTMLSelectElement, desired);
    case 'listbox':
      return fillListbox(el, desired);
    case 'combobox':
      return fillCombobox(el as HTMLInputElement, desired, query ?? desired[0] ?? textValue, field);
    case 'radio':
      return fillRadio(field.radios ?? [], desired);
    default:
      return { ok: false, reason: 'Unsupported field type' };
  }
}
