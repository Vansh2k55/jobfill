import { loadAll, saveSettings } from '../shared/storage';
import type { FillSummary } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function scriptId(origin: string): string {
  return `auto-${origin.replace(/[^a-z0-9]/gi, '_')}`;
}

async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** Inject the content script. activeTab covers the top frame; other frames only where we have access. */
async function inject(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
  } catch {
    // Some frames (e.g. a cross-origin embedded form we have no access to) can't be injected.
  }
}

function showError(msg: string) {
  const e = $('error');
  e.textContent = msg;
  e.hidden = !msg;
}

function render(results: Array<{ frameId: number; summary: FillSummary }>, tabId: number) {
  const filled = results.reduce((n, r) => n + r.summary.filled.length, 0);
  const kept = results.reduce((n, r) => n + r.summary.kept, 0);
  const attention = results.flatMap((r) => r.summary.attention.map((a) => ({ ...a, frameId: r.frameId })));
  $('result').hidden = false;
  const adapters = [...new Set(results.map((r) => r.summary.adapter))].join(', ');
  $('stats').innerHTML = results.length
    ? `<b class="ok">${filled}</b> filled · <b class="warn">${attention.length}</b> need attention · ${kept} kept <span class="muted">(${adapters})</span>`
    : 'No form fields found on this page.';
  const box = $('attention');
  box.replaceChildren();
  for (const a of attention) {
    const b = document.createElement('button');
    b.className = 'item';
    b.textContent = a.label;
    const small = document.createElement('small');
    small.textContent = a.reason ?? '';
    b.append(small);
    b.onclick = () =>
      chrome.scripting.executeScript({
        target: { tabId, frameIds: [a.frameId] },
        func: (id: string) => window.__jobfill?.focus(id),
        args: [a.id],
      });
    box.append(b);
  }
}

async function main() {
  const tab = await activeTab();
  const data = await loadAll();
  const p = data.profile;
  $('profile-warning').hidden = !!(p.firstName || p.email || p.education.length || p.experience.length);
  $('edit-profile').onclick = (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  };

  const url = tab?.url ? new URL(tab.url) : null;
  const usable = !!(tab?.id && url && /^(https?|file):$/.test(url.protocol));
  const fillBtn = $<HTMLButtonElement>('fill');
  const autoBox = $<HTMLInputElement>('auto');
  fillBtn.disabled = !usable;
  autoBox.disabled = !usable || url?.protocol === 'file:';
  if (!usable || !tab?.id || !url) {
    $('site').textContent = 'Open a job application page to use JobFill.';
    return;
  }
  const tabId = tab.id;
  const origin = url.origin;
  $('site').textContent = url.hostname || url.pathname.split('/').pop() || '';
  autoBox.checked = data.settings.autoOrigins.includes(origin);

  fillBtn.onclick = async () => {
    showError('');
    fillBtn.disabled = true;
    fillBtn.textContent = 'Filling…';
    try {
      await inject(tabId);
      const res = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => window.__jobfill?.fill() ?? null,
      }).catch(() => chrome.scripting.executeScript({ target: { tabId }, func: () => window.__jobfill?.fill() ?? null }));
      const results = res
        .filter((r) => r.result)
        .map((r) => ({ frameId: r.frameId, summary: r.result as unknown as FillSummary }));
      render(results, tabId);
    } catch (err) {
      showError(`Could not fill this page: ${(err as Error).message}`);
    } finally {
      fillBtn.disabled = false;
      fillBtn.textContent = 'Fill this page';
    }
  };

  autoBox.onchange = async () => {
    showError('');
    const settings = (await loadAll()).settings;
    const pattern = `${origin}/*`;
    const id = scriptId(origin);
    if (autoBox.checked) {
      // Ask for this one site only, at the moment you opt in.
      const granted = await chrome.permissions.request({ origins: [pattern] });
      if (!granted) {
        autoBox.checked = false;
        return;
      }
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
      if (!existing.length) {
        await chrome.scripting.registerContentScripts([
          { id, matches: [pattern], js: ['content.js'], runAt: 'document_idle', allFrames: true, persistAcrossSessions: true },
        ]);
      }
      settings.autoOrigins = [...new Set([...settings.autoOrigins, origin])];
      await saveSettings(settings);
      await inject(tabId);
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => window.__jobfill?.setAuto(true) }).catch(() => undefined);
    } else {
      settings.autoOrigins = settings.autoOrigins.filter((o) => o !== origin);
      await saveSettings(settings);
      await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => undefined);
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => window.__jobfill?.setAuto(false) }).catch(() => undefined);
      await chrome.permissions.remove({ origins: [pattern] }).catch(() => undefined);
    }
  };
}

void main();
