import type { Server } from 'node:http';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fill, launch, openForm, state } from './harness';
import type { FillSummary } from '../../src/shared/types';

interface Work { company: string; jobTitle: string; location: string; current: boolean; fromM: string; fromY: string; toM: string; toY: string; description: string }
interface Edu { school: string[]; degree: string; fieldOfStudy: string[]; gpa: string; firstYear: string; lastYear: string }
interface WD {
  step: number; hear: string[]; country: string; firstName: string; lastName: string; address1: string; city: string; state: string; postal: string;
  email: string; deviceType: string; phoneCode: string; phone: string; previousWorker: string;
  work: Work[]; edu: Edu[]; skills: string[]; resume: string; linkedin: string; qAuth: string; qSponsor: string; qEligible: string; gender: string; consent: boolean;
}

let browser: Browser;
let server: Server;
let base: string;
beforeAll(async () => ({ browser, server, base } = await launch()));
afterAll(async () => {
  await browser?.close();
  server?.close();
});

const wd = (p: Page) => state<WD>(p);
const reasons = (s: FillSummary) => s.attention.map((a) => `${a.label} :: ${a.reason}`);

/** The user's own actions on step 1 (things the extension deliberately leaves alone), then Next. */
async function finishStep1AsUser(page: Page) {
  await page.click('#phoneNumber--phoneType');
  await page.click('li[role=option]:has-text("Mobile")');
  await page.check('input[name=previousWorker][value=No]');
  await page.click('[data-automation-id=bottom-navigation-next-button]');
  await page.waitForSelector('text=Work Experience 1');
}

const EXPECTED_WORK = [
  { company: 'Acme Robotics', jobTitle: 'Software Engineering Intern', location: 'Hyderabad, Telangana, India', current: true, fromM: '05', fromY: '2026', toM: '', toY: '' },
  { company: 'Bluefin Analytics', jobTitle: 'Data Science Intern', location: 'Pune, Maharashtra, India', current: false, fromM: '12', fromY: '2025', toM: '02', toY: '2026' },
  { company: 'Cedar Labs', jobTitle: 'Web Development Intern', location: 'Mumbai, Maharashtra, India', current: false, fromM: '05', fromY: '2025', toM: '07', toY: '2025' },
];

describe('Workday (simulated multi-step application)', () => {
  it('fills every step, adds blocks without duplicates, keeps manual edits, and never navigates', async () => {
    const page = await openForm(browser, `${base}/workday.html`);

    // ---- Step 1: My Information
    const s1 = await fill(page);
    let st = await wd(page);
    expect(st).toMatchObject({
      step: 0, hear: ['LinkedIn'], country: 'India', firstName: 'Aarav', lastName: 'Sharma', address1: '12 MG Road',
      city: 'Bengaluru', state: 'Karnataka', postal: '560001', email: 'aarav.sharma@example.com',
      phoneCode: 'India (+91)', phone: '9876543210', deviceType: '', previousWorker: '',
    });
    expect(reasons(s1)).toEqual([
      'Have you previously worked for Acme Corp as an employee or contractor? :: No saved answer — answer it yourself',
      'Phone Device Type :: Not in your profile — fill it in',
    ]);
    await finishStep1AsUser(page);

    // ---- Step 2: My Experience — 1 degree, 3 internships, form starts with one blank experience block
    const s2 = await fill(page);
    st = await wd(page);
    expect(st.step).toBe(1);
    expect(st.work).toHaveLength(3);
    st.work.forEach((w, i) => expect(w).toMatchObject(EXPECTED_WORK[i]));
    expect(st.work[0].description).toBe('Built ROS tooling for warehouse robots.');
    expect(st.edu).toEqual([
      expect.objectContaining({
        school: ['Northfield Institute of Technology'], degree: "Bachelor's Degree", fieldOfStudy: ['Computer Science'],
        gpa: '8.7/10', firstYear: '2023', lastYear: '2027',
      }),
    ]);
    expect(st.skills).toEqual(['Python', 'TypeScript', 'React', 'SQL']);
    expect(st.linkedin).toBe('https://www.linkedin.com/in/aarav-sharma-example');
    expect(st.city).toBe('Bengaluru'); // home city untouched by employer locations
    expect(reasons(s2)).toEqual(expect.arrayContaining([
      'Skills :: Not offered by this form: Kubernetes',
      'Resume/CV :: Attach this file yourself',
    ]));
    expect(s2.attention).toHaveLength(2);

    // ---- Second click: no duplicates, nothing rewritten
    const before = JSON.stringify(st);
    const again = await fill(page);
    expect(again.filled).toHaveLength(0);
    expect(JSON.stringify(await wd(page))).toBe(before);

    // ---- Manual correction + clearing survive a React re-render and another fill
    await page.fill('#workExperience-2--jobTitle', 'Data Science Intern (Forecasting)');
    await page.fill('#workExperience-3--roleDescription', '');
    await page.click('#force-rerender');
    await fill(page);
    st = await wd(page);
    expect(st.work).toHaveLength(3);
    expect(st.work[1].jobTitle).toBe('Data Science Intern (Forecasting)');
    expect(st.work[2].description).toBe('');
    expect(st.edu).toHaveLength(1);

    // ---- The user attaches the résumé; the form's own validation accepts the autofilled values
    await page.setInputFiles('#resumeAttachments--attachments', { name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await page.click('[data-automation-id=bottom-navigation-next-button]');
    await page.waitForSelector('text=Are you legally authorized');
    expect((await wd(page)).step).toBe(2);

    // ---- Step 3: Application Questions
    const s3 = await fill(page);
    st = await wd(page);
    expect(st).toMatchObject({ qAuth: 'No', qSponsor: 'Yes', qEligible: '' });
    expect(reasons(s3)).toEqual([
      'Are you legally eligible to work in the country where this position is located? :: Work authorization question does not name a country',
    ]);

    // ---- Revisit step 2: still one of each entry, correction intact
    await page.click('[data-automation-id=bottom-navigation-back-button]');
    await page.waitForSelector('text=Work Experience 3');
    await fill(page);
    st = await wd(page);
    expect(st.work).toHaveLength(3);
    expect(st.edu).toHaveLength(1);
    expect(st.work[1].jobTitle).toBe('Data Science Intern (Forecasting)');
    expect(st.step).toBe(1);

    // ---- Step 4: consent stays unchecked and is flagged
    await page.click('[data-automation-id=bottom-navigation-next-button]');
    await page.waitForSelector('text=Are you legally authorized');
    await page.click('#primaryQuestionnaire--q3');
    await page.click('li[role=option]:has-text("Yes")');
    await page.click('[data-automation-id=bottom-navigation-next-button]');
    await page.waitForSelector('text=Terms and Conditions');
    const s4 = await fill(page);
    st = await wd(page);
    expect(st.step).toBe(3);
    expect(st.consent).toBe(false);
    expect(st.gender).toBe('');
    expect(reasons(s4)).toEqual(['I have read and consent to the Terms and Conditions :: Consent or acknowledgement — check it yourself if you agree']);

    // ---- Clicking a summary item jumps to the field
    const focused = await page.evaluate((id) => {
      window.__jobfill!.focus(id);
      return new Promise<string>((r) => setTimeout(() => r(document.activeElement?.id ?? ''), 400));
    }, s4.attention[0].id);
    expect(focused).toBe('termsAndConditions--acceptTermsAndAgreements');
    await page.close();
  });

  it('matches résumé-parsed blocks instead of duplicating them', async () => {
    const page = await openForm(browser, `${base}/workday.html?resumeParsed=1`);
    await fill(page);
    await finishStep1AsUser(page);
    const s = await fill(page);
    let st = await wd(page);
    // Block 1 (parsed "Acme Robotics Pvt Ltd") is completed in place; block 2 is not in the profile and is left alone.
    expect(st.work.map((w) => w.company)).toEqual(['Acme Robotics Pvt Ltd', 'Globex Student Club', 'Bluefin Analytics', 'Cedar Labs']);
    expect(st.work[0]).toMatchObject({ jobTitle: 'Software Engineering Intern', current: true, location: 'Hyderabad, Telangana, India' });
    expect(st.work[1]).toMatchObject({ jobTitle: 'Volunteer', location: '', fromM: '' });
    expect(reasons(s)).toEqual(expect.arrayContaining(['Work Experience 2 :: “Globex Student Club” is not in your profile — review or remove this entry']));
    await fill(page);
    st = await wd(page);
    expect(st.work).toHaveLength(4);
    expect(st.edu).toHaveLength(1);
    await page.close();
  });

  it('auto mode fills each step as it appears and respects edits after re-render', async () => {
    const page = await openForm(browser, `${base}/workday.html`, { auto: true });
    await page.waitForFunction(() => (window as unknown as { __mockState: WD }).__mockState.phone === '9876543210', null, { timeout: 20000 });
    await finishStep1AsUser(page);
    await page.waitForFunction(() => {
      const s = (window as unknown as { __mockState: WD }).__mockState;
      return s.work.length === 3 && s.work[2].toY === '2025' && s.edu.length === 1 && s.edu[0].lastYear === '2027' && s.skills.length === 4;
    }, null, { timeout: 60000 });
    // Let any trailing auto pass finish, then edit and force a re-render: auto mode re-runs on the new DOM.
    await page.waitForTimeout(1500);
    await page.fill('#workExperience-1--location', 'Hyderabad (hybrid)');
    await page.click('#force-rerender');
    await page.waitForTimeout(4000);
    const st = await wd(page);
    expect(st.step).toBe(1); // auto mode never presses Next
    expect(st.work).toHaveLength(3);
    expect(st.edu).toHaveLength(1);
    expect(st.work[0].location).toBe('Hyderabad (hybrid)');
    await page.close();
  });
});
