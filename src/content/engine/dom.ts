export type FormControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function waitFor<T>(fn: () => T | null | undefined | false, timeout = 3000, interval = 50): Promise<T | null> {
  const end = Date.now() + timeout;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(interval);
  }
}

export function isVisible(el: Element): boolean {
  if (!el.isConnected) return false;
  const h = el as HTMLElement;
  if (h.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  const style = getComputedStyle(h);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return h.getClientRects().length > 0;
}

/**
 * Set a value through the native setter so React/Vue value trackers notice the change, then fire the
 * events frameworks and validators listen to.
 */
export function setNativeValue(el: FormControl, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

export function focus(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
}

export function blur(el: HTMLElement): void {
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  el.blur();
  el.dispatchEvent(new FocusEvent('blur'));
}

export function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  focus(el);
  setNativeValue(el, value);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Last resort for stubborn editors: behaves like a real paste into the focused field. */
export function insertViaCommand(el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean {
  focus(el);
  el.select();
  try {
    return document.execCommand('insertText', false, value);
  } catch {
    return false;
  }
}

export function pressKey(el: HTMLElement, key: string): void {
  const codes: Record<string, number> = { Enter: 13, Escape: 27, ArrowDown: 40, Tab: 9, ' ': 32 };
  const init: KeyboardEventInit = {
    key,
    code: key === ' ' ? 'Space' : key,
    keyCode: codes[key] ?? 0,
    which: codes[key] ?? 0,
    bubbles: true,
    cancelable: true,
  } as KeyboardEventInit;
  el.dispatchEvent(new KeyboardEvent('keydown', init));
  el.dispatchEvent(new KeyboardEvent('keypress', init));
  el.dispatchEvent(new KeyboardEvent('keyup', init));
}

/** Pointer + mouse sequence; covers widgets that open on mousedown (react-select) or click (Workday). */
export function realClick(el: HTMLElement): void {
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', base));
  el.dispatchEvent(new PointerEvent('pointerup', { ...base, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', base));
  el.dispatchEvent(new MouseEvent('click', base));
}

export function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function byIdList(ids: string | null, root: Document = document): Element[] {
  if (!ids) return [];
  return ids
    .split(/\s+/)
    .map((id) => root.getElementById(id))
    .filter((e): e is HTMLElement => !!e);
}

/** Resolves when the DOM has been quiet for `quiet` ms (or `max` elapsed). */
export function domSettled(quiet = 150, max = 2000): Promise<void> {
  return new Promise((resolve) => {
    let timer = setTimeout(done, quiet);
    const hard = setTimeout(done, max);
    const mo = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(done, quiet);
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true });
    function done() {
      mo.disconnect();
      clearTimeout(timer);
      clearTimeout(hard);
      resolve();
    }
  });
}
