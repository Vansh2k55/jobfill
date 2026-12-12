import { detectAdapter } from './adapters';
import { collectFields } from './engine/matcher';
import { focusItem, runFill } from './engine/fill';
import { showPanel } from './panel';
import { loadAll } from '../shared/storage';
import type { FillSummary } from '../shared/types';

interface JobFillApi {
  fill(): Promise<FillSummary | null>;
  focus(id: string): boolean;
  setAuto(on: boolean): void;
  isAuto(): boolean;
}

declare global {
  interface Window {
    __jobfill?: JobFillApi;
  }
}

if (!window.__jobfill) {
  let running: Promise<FillSummary | null> | null = null;
  let rerun = false;
  let auto = false;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const seen = new WeakSet<Element>();

  const fill = (): Promise<FillSummary | null> => {
    if (running) {
      rerun = true;
      return running;
    }
    running = (async () => {
      try {
        const { profile, answers } = await loadAll();
        const fields = collectFields();
        if (!fields.length) return null; // nothing fillable in this frame
        const summary = await runFill(profile, answers, detectAdapter());
        collectFields().forEach((f) => seen.add(f.el));
        if (summary.filled.length || summary.attention.length || window === window.top) {
          showPanel(summary, (id) => focusItem(id), auto);
        }
        return summary;
      } finally {
        running = null;
        if (rerun) {
          rerun = false;
          schedule();
        }
      }
    })();
    return running;
  };

  /** Auto mode: fill when new, unseen fields appear (a new Workday step, a re-render, a new block). */
  const check = () => {
    if (!auto) return;
    const fresh = collectFields().some((f) => !seen.has(f.el));
    if (fresh) void fill();
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 700);
  };

  const setAuto = (on: boolean) => {
    auto = on;
    observer?.disconnect();
    observer = null;
    if (on) {
      observer = new MutationObserver(schedule);
      observer.observe(document.body, { childList: true, subtree: true });
      schedule();
    }
  };

  window.__jobfill = { fill, focus: focusItem, setAuto, isAuto: () => auto };

  void loadAll().then(({ settings }) => {
    let origin = location.origin;
    try {
      if (window.top && window.top !== window) origin = window.top.location.origin;
    } catch {
      /* cross-origin frame: use our own origin */
    }
    if (settings.autoOrigins.includes(origin) || settings.autoOrigins.includes(location.origin)) setAuto(true);
  });
}
