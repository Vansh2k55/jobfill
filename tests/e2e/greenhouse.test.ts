import type { Server } from 'node:http';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fill, launch, openForm, state } from './harness';

interface Edu { school: string; degree: string; discipline: string; startMonth: string; startYear: string; endMonth: string; endYear: string }
interface Emp { company: string; title: string; startMonth: string; startYear: string; endMonth: string; endYear: string; current: boolean }
interface GH {
  firstName: string; lastName: string; preferredName: string; email: string; country: string; phone: string; location: string; resume: string;
  education: Edu[]; employment: Emp[]; linkedin: string; website: string;
  qAuth: string; qSponsor: string; qCanada: string; qEligible: string; qRelocate: string; why: string; gdpr: boolean;
}

let browser: Browser;
let server: Server;
let base: string;
beforeAll(async () => ({ browser, server, base } = await launch()));
afterAll(async () => {
  await browser?.close();
  server?.close();
});

const gh = (p: Page) => state<GH>(p);

async function pick(page: Page, inputId: string, option: string) {
  await page.click(`#${inputId}`);
  await page.click(`#${inputId}-listbox [role=option]:text-is("${option}")`);
}

describe('Greenhouse (simulated application)', () => {
  it('fills contact, education, three internships and saved answers; no duplicates; edits survive', async () => {
    const page = await openForm(browser, `${base}/greenhouse.html`);
    const s1 = await fill(page);
    let st = await gh(page);

    expect(st).toMatchObject({
      firstName: 'Aarav', lastName: 'Sharma', preferredName: '', email: 'aarav.sharma@example.com', country: 'India +91',
      location: 'Bengaluru, Karnataka, India', linkedin: 'https://www.linkedin.com/in/aarav-sharma-example', website: 'https://aarav.example.dev',
      qAuth: 'No', qSponsor: 'Yes', qCanada: '', qEligible: '', qRelocate: '', why: '', gdpr: false, resume: '',
    });
    expect(st.phone).toMatch(/9876543210$/);
    expect(st.education).toEqual([
      expect.objectContaining({ school: 'Northfield Institute of Technology', degree: "Bachelor's Degree", discipline: 'Computer Science', startMonth: 'August', startYear: '2023', endMonth: 'May', endYear: '2027' }),
    ]);
    expect(st.employment).toEqual([
      expect.objectContaining({ company: 'Acme Robotics', title: 'Software Engineering Intern', startMonth: 'May', startYear: '2026', endMonth: '', endYear: '', current: true }),
      expect.objectContaining({ company: 'Bluefin Analytics', title: 'Data Science Intern', startMonth: 'December', startYear: '2025', endMonth: 'February', endYear: '2026', current: false }),
      expect.objectContaining({ company: 'Cedar Labs', title: 'Web Development Intern', startMonth: 'May', startYear: '2025', endMonth: 'July', endYear: '2025', current: false }),
    ]);
    expect(s1.adapter).toBe('Greenhouse');
    expect(s1.attention.map((a) => `${a.label} :: ${a.reason}`)).toEqual([
      'Resume/CV :: Attach this file yourself',
      'Are you authorized to work in Canada? :: No saved work authorization answer for Canada',
      'Are you eligible to work in the country where this role is based? :: Work authorization question does not name a country',
      'Why do you want to work at Acme? :: No saved answer — answer it yourself',
      'I consent to Acme storing and processing my personal data for recruiting purposes. :: Consent or acknowledgement — check it yourself if you agree',
    ]);

    // Second fill: nothing added or changed.
    const snapshot = JSON.stringify(st);
    const again = await fill(page);
    expect(again.filled).toHaveLength(0);
    expect(JSON.stringify(await gh(page))).toBe(snapshot);

    // Manual correction survives a full form re-mount and another fill.
    await page.fill('#title-1', 'Data Science Intern (Forecasting)');
    await page.click('#force-rerender');
    await fill(page);
    st = await gh(page);
    expect(st.employment).toHaveLength(3);
    expect(st.education).toHaveLength(1);
    expect(st.employment[1].title).toBe('Data Science Intern (Forecasting)');

    // Submitting now: the form's own validation only complains about what was left for the user.
    await page.click('button[type=submit]');
    expect(await page.locator('#errors li').allTextContents()).toEqual([
      'Resume/CV can\'t be blank', 'Eligibility can\'t be blank', 'Why Acme can\'t be blank', 'Consent is required',
    ]);

    // The user completes those, and the application validates.
    await page.setInputFiles('#resume', { name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await pick(page, 'question_1006', 'Yes');
    await page.fill('#question_1008', 'I love robotics.');
    await page.check('#gdpr_consent');
    await page.click('button[type=submit]');
    await page.waitForSelector('#submitted');
    await page.close();
  });

  it('jumps to an unresolved field from the summary', async () => {
    const page = await openForm(browser, `${base}/greenhouse.html`);
    const s = await fill(page);
    const why = s.attention.find((a) => a.label.startsWith('Why do you want'))!;
    const focused = await page.evaluate((id) => {
      window.__jobfill!.focus(id);
      return new Promise<string>((r) => setTimeout(() => r(document.activeElement?.id ?? ''), 400));
    }, why.id);
    expect(focused).toBe('question_1008');
    // The in-page panel lists the same items and its buttons jump too.
    const panelItems = await page.evaluate(() =>
      [...document.querySelector('[data-jobfill-ui]')!.shadowRoot!.querySelectorAll('button.item')].map((b) => b.firstChild?.textContent),
    );
    expect(panelItems).toContain('Why do you want to work at Acme?');
    await page.close();
  });
});
