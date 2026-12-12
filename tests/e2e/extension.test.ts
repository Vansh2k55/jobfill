import { join } from 'node:path';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { chromium, type BrowserContext } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromiumPath, ROOT } from './harness';
// @ts-expect-error plain JS module
import { startServer } from '../../scripts/serve-forms.mjs';

const DIST = join(ROOT, 'dist');
let ctx: BrowserContext;
let profileDir: string;
let extId: string;

beforeAll(async () => {
  profileDir = mkdtempSync(join(tmpdir(), 'jobfill-'));
  ctx = await chromium.launchPersistentContext(profileDir, {
    executablePath: chromiumPath(),
    headless: true,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  // No background worker: read the id from the extensions internals page.
  const page = await ctx.newPage();
  await page.goto('chrome://extensions-internals');
  const json = await page.locator('pre').first().textContent();
  const exts = JSON.parse(json ?? '[]') as Array<{ id: string; name: string }>;
  extId = exts.find((e) => e.name.startsWith('JobFill'))?.id ?? '';
  await page.close();
});
afterAll(async () => {
  await ctx?.close();
  rmSync(profileDir, { recursive: true, force: true });
});

describe('unpacked extension in Chromium', () => {
  it('loads the manifest', () => {
    expect(extId).toMatch(/^[a-p]{32}$/);
  });

  it('imports and saves a profile to chrome.storage.local from the profile page', async () => {
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${extId}/options.html`);
    await page.setInputFiles('#import', join(ROOT, 'test-forms', 'sample-profile.json'));
    await expect.poll(() => page.locator('#status').textContent()).toContain('Imported');
    await page.click('#save');
    await expect.poll(() => page.locator('#status').textContent()).toBe('Saved on this device.');
    const stored = (await page.evaluate(() => chrome.storage.local.get(['profile', 'answers']))) as { profile: { experience: unknown[]; education: Array<{ gpaScale: string }> }; answers: unknown[] };
    expect(stored.profile.experience).toHaveLength(3);
    expect(stored.profile.education[0].gpaScale).toBe('10');
    expect(stored.answers).toHaveLength(3);

    await page.reload();
    await expect.poll(() => page.locator('input[type=month]').count()).toBeGreaterThan(0);
    expect(await page.locator('h3').allTextContents()).toEqual(expect.arrayContaining(['Software Engineering Intern @ Acme Robotics', 'Northfield Institute of Technology']));
    expect(errors).toEqual([]);
    await page.close();
  });

  it('rejects a sponsorship answer without a country', async () => {
    const page = await ctx.newPage();
    await page.goto(`chrome-extension://${extId}/options.html`);
    await page.click('text=+ Add saved answer');
    const last = page.locator('.entry').last();
    await last.locator('input').first().fill('Do you need sponsorship?');
    await last.locator('select').selectOption('sponsorship');
    await last.locator('input').last().fill('Yes');
    await page.click('#save');
    await expect.poll(() => page.locator('#status').textContent()).toMatch(/need a country/);
    await page.close();
  });

  it('renders the popup', async () => {
    const page = await ctx.newPage();
    await page.goto(`chrome-extension://${extId}/popup.html`);
    await expect.poll(() => page.locator('#site').textContent()).toMatch(/Open a job application page/);
    expect(await page.locator('#fill').isDisabled()).toBe(true);
    await page.close();
  });
});

describe('real extension pipeline (storage → injection → fill, and auto mode)', () => {
  // Same build, but the manifest pre-grants the local test server so no permission prompt is needed.
  let ctx2: BrowserContext;
  let dir2: string;
  let server: Server;
  let base: string;
  let id2: string;

  beforeAll(async () => {
    dir2 = mkdtempSync(join(tmpdir(), 'jobfill-ext-'));
    const ext = join(dir2, 'ext');
    cpSync(DIST, ext, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
    manifest.host_permissions = ['http://127.0.0.1/*'];
    writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest));
    server = await startServer(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    ctx2 = await chromium.launchPersistentContext(join(dir2, 'profile'), {
      executablePath: chromiumPath(),
      headless: true,
      viewport: { width: 1200, height: 900 },
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    const page = await ctx2.newPage();
    await page.goto('chrome://extensions-internals');
    const exts = JSON.parse((await page.locator('pre').first().textContent()) ?? '[]') as Array<{ id: string; name: string }>;
    id2 = exts.find((e) => e.name.startsWith('JobFill'))!.id;
    await page.goto(`chrome-extension://${id2}/options.html`);
    await page.setInputFiles('#import', join(ROOT, 'test-forms', 'sample-profile.json'));
    await page.waitForSelector('#status:has-text("Imported")');
    await page.click('#save');
    await page.waitForSelector('#status:has-text("Saved on this device.")');
  });
  afterAll(async () => {
    await ctx2?.close();
    server?.close();
    rmSync(dir2, { recursive: true, force: true });
  });

  it('injects content.js the way the popup does and fills from chrome.storage', async () => {
    const form = await ctx2.newPage();
    await form.goto(`${base}/greenhouse.html`);
    await form.waitForSelector('#first_name');
    const ext = await ctx2.newPage();
    await ext.goto(`chrome-extension://${id2}/options.html`);
    const summary = await ext.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url: url + '/*' });
      await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['content.js'] });
      const res = await chrome.scripting.executeScript({ target: { tabId: tab.id! }, func: () => window.__jobfill!.fill() });
      return res[0].result as { filled: unknown[]; attention: unknown[] };
    }, base);
    expect(summary.filled.length).toBeGreaterThan(25);
    const st = await form.evaluate(() => (window as unknown as { __mockState: { firstName: string; employment: unknown[]; qSponsor: string } }).__mockState);
    expect(st.firstName).toBe('Aarav');
    expect(st.employment).toHaveLength(3);
    expect(st.qSponsor).toBe('Yes');
    await form.close();
    await ext.close();
  });

  it('auto mode: a registered content script fills new pages on that site by itself', async () => {
    const ext = await ctx2.newPage();
    await ext.goto(`chrome-extension://${id2}/options.html`);
    await ext.evaluate(async (origin) => {
      await chrome.scripting.registerContentScripts([
        { id: 'auto-test', matches: [origin + '/*'], js: ['content.js'], runAt: 'document_idle', allFrames: true },
      ]);
      await chrome.storage.local.set({ settings: { autoOrigins: [origin] } });
    }, base);
    const form = await ctx2.newPage();
    await form.goto(`${base}/workday.html`);
    await form.waitForFunction(() => (window as unknown as { __mockState: { phone: string } }).__mockState.phone === '9876543210', null, { timeout: 30000 });
    const st = await form.evaluate(() => (window as unknown as { __mockState: { step: number; firstName: string } }).__mockState);
    expect(st).toMatchObject({ step: 0, firstName: 'Aarav' });
    await form.close();
    await ext.close();
  });
});
