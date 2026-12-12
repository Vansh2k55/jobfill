import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { chromium, type Browser, type Page } from 'playwright-core';
// @ts-expect-error plain JS module
import { startServer } from '../../scripts/serve-forms.mjs';
import type { FillSummary, Profile, SavedAnswer } from '../../src/shared/types';

export const ROOT = join(__dirname, '..', '..');
export const fixture = JSON.parse(readFileSync(join(ROOT, 'test-forms', 'sample-profile.json'), 'utf8')) as {
  profile: Profile;
  answers: SavedAnswer[];
};

/** Any Chromium we can drive: Playwright's cache, then installed Chrome / Edge. */
export function chromiumPath(): string | undefined {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const pw = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright');
  const linux = join(homedir(), '.cache', 'ms-playwright');
  for (const base of [pw, linux]) {
    if (!existsSync(base)) continue;
    const dirs = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) {
      for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const p = join(base, d, exe);
        if (existsSync(p)) return p;
      }
    }
  }
  for (const p of [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

export async function launch(): Promise<{ browser: Browser; server: Server; base: string }> {
  const server: Server = await startServer(0);
  const port = (server.address() as { port: number }).port;
  const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true });
  return { browser, server, base: `http://127.0.0.1:${port}` };
}

/**
 * Open a test form with the real built content script (dist/content.js) and a chrome.storage stub that
 * serves the sample profile, exactly as the extension would read it.
 */
export async function openForm(browser: Browser, url: string, opts: { auto?: boolean } = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  await page.addInitScript(
    ({ data, auto }) => {
      const store = { profile: data.profile, answers: data.answers, settings: { autoOrigins: auto ? [location.origin] : [] } };
      Object.defineProperty(window, 'chrome', {
        configurable: true,
        value: { storage: { local: { get: async () => structuredClone(store), set: async () => undefined } } },
      });
    },
    { data: fixture, auto: !!opts.auto },
  );
  await page.goto(url);
  await page.waitForSelector('#root > *');
  await page.addScriptTag({ path: join(ROOT, 'dist', 'content.js') });
  return page;
}

export function fill(page: Page): Promise<FillSummary> {
  return page.evaluate(() => window.__jobfill!.fill()) as Promise<FillSummary>;
}

export function state<T = Record<string, unknown>>(page: Page): Promise<T> {
  return page.evaluate(() => (window as unknown as { __mockState: unknown }).__mockState) as Promise<T>;
}
