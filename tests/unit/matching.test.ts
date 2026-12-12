// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { lookupAnswer, classifyQuestion } from '../../src/content/engine/answers';
import { classify } from '../../src/content/engine/matcher';
import { bestOption, degreeCandidates, detectCountries, formatDateForText, sameOrg, countryCandidates } from '../../src/content/engine/text';
import type { SavedAnswer } from '../../src/shared/types';

const saved: SavedAnswer[] = [
  { id: '1', category: 'work-authorization', country: 'United States', question: 'Are you legally authorized to work in the United States?', answer: 'No' },
  { id: '2', category: 'sponsorship', country: 'United States', question: 'Will you now or in the future require visa sponsorship to work in the United States?', answer: 'Yes' },
  { id: '3', category: 'general', country: '', question: 'How did you hear about us?', answer: 'LinkedIn' },
];

describe('saved answers', () => {
  it('uses a sensitive answer only when category, country and wording match', () => {
    expect(lookupAnswer('Are you legally authorized to work in the United States?', saved)).toMatchObject({ kind: 'answer', answer: 'No' });
    expect(lookupAnswer('Are you authorized to work in the U.S.?', saved)).toMatchObject({ kind: 'answer', answer: 'No' });
    expect(
      lookupAnswer('Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status) to work in the United States?', saved),
    ).toMatchObject({ kind: 'answer', answer: 'Yes' });
  });

  it('leaves questions without a country for review', () => {
    expect(lookupAnswer('Are you legally eligible to work in the country where this position is located?', saved)).toMatchObject({ kind: 'review' });
  });

  it('never reuses an answer saved for another country', () => {
    const r = lookupAnswer('Are you legally authorized to work in Canada?', saved);
    expect(r).toMatchObject({ kind: 'review' });
    expect((r as { reason: string }).reason).toMatch(/Canada/);
  });

  it('flags opposite-polarity wording instead of reusing the answer', () => {
    expect(lookupAnswer('Can you work in the United States without visa sponsorship now or in the future?', saved)).toMatchObject({ kind: 'review' });
  });

  it('flags questions that mention several countries', () => {
    expect(lookupAnswer('Are you authorized to work in the United States or Canada?', saved)).toMatchObject({ kind: 'review' });
  });

  it('flags conflicting saved answers', () => {
    const conflicting = [...saved, { ...saved[0], id: '9', answer: 'Yes' }];
    expect(lookupAnswer('Are you legally authorized to work in the United States?', conflicting)).toMatchObject({ kind: 'review' });
  });

  it('matches general questions by wording and ignores unrelated ones', () => {
    expect(lookupAnswer('How did you hear about us?', saved)).toMatchObject({ kind: 'answer', answer: 'LinkedIn' });
    expect(lookupAnswer('Why do you want to work here?', saved)).toEqual({ kind: 'none' });
  });

  it('classifies question categories', () => {
    expect(classifyQuestion('Do you require H-1B sponsorship?')).toBe('sponsorship');
    expect(classifyQuestion('Do you have the right to work in the UK?')).toBe('work-authorization');
    expect(classifyQuestion('Are you willing to relocate?')).toBe('general');
  });

  it('detects countries, including abbreviations', () => {
    expect(detectCountries('Are you authorized to work in the U.S.?')).toEqual(['United States']);
    expect(detectCountries('Right to work in the UK')).toEqual(['United Kingdom']);
    expect(detectCountries('Do you live in India?')).toEqual(['India']);
    expect(detectCountries('Tell us about us')).toEqual([]);
  });
});

describe('option matching', () => {
  it('maps a degree to generic degree options', () => {
    const opts = ['High School Diploma', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Doctorate'];
    expect(opts[bestOption(opts, degreeCandidates('Bachelor of Technology', 'bachelor'))!.index]).toBe("Bachelor's Degree");
    expect(opts[bestOption(opts, degreeCandidates('Master of Science', 'master'))!.index]).toBe("Master's Degree");
  });

  it('prefers the exact degree name and abbreviation when offered', () => {
    const opts = ['B.Tech', 'B.Sc', "Bachelor's Degree"];
    expect(opts[bestOption(opts, degreeCandidates('Bachelor of Technology', 'bachelor'))!.index]).toBe('B.Tech');
  });

  it('matches country aliases', () => {
    const opts = ['India', 'United States of America', 'Canada'];
    expect(opts[bestOption(opts, countryCandidates('USA'))!.index]).toBe('United States of America');
    const phone = ['Indonesia +62', 'India +91'];
    expect(phone[bestOption(phone, countryCandidates('India'))!.index]).toBe('India +91');
  });

  it('returns null rather than guessing', () => {
    expect(bestOption(['Mechanical Engineering', 'Civil Engineering'], ['Computer Science'])).toBeNull();
    expect(bestOption(['United States of America (+1)', 'Canada (+1)'], ['+1'])).toBeNull();
  });

  it('prefers exact matches over longer options', () => {
    const opts = ['Computer Science and Engineering', 'Computer Science'];
    expect(opts[bestOption(opts, ['Computer Science'])!.index]).toBe('Computer Science');
  });

  it('compares organisation names loosely', () => {
    expect(sameOrg('Acme Robotics Pvt Ltd', 'Acme Robotics')).toBe(true);
    expect(sameOrg('Globex Student Club', 'Acme Robotics')).toBe(false);
  });

  it('formats dates for text boxes from placeholders', () => {
    expect(formatDateForText('2027-05', 'full', 'MM/YYYY')).toBe('05/2027');
    expect(formatDateForText('2027-05', 'full', 'mm/dd/yyyy')).toBe('05/01/2027');
    expect(formatDateForText('2027-05', 'year', '')).toBe('2027');
    expect(formatDateForText('2027-05', 'month', '')).toBe('05');
  });
});

describe('field classification', () => {
  function build(html: string) {
    document.body.innerHTML = html;
    return (id: string) => {
      const el = document.getElementById(id)!;
      return classify(el, el.tagName === 'TEXTAREA' ? 'textarea' : 'text');
    };
  }

  it('distinguishes my city from an employer city', () => {
    const f = build(`
      <div data-automation-id="addressSection"><h3>Address</h3>
        <label for="c1">City</label><input id="c1">
      </div>
      <div role="group" aria-labelledby="wh"><h3 id="wh">Work Experience</h3>
        <div data-automation-id="workExperience-1"><h4>Work Experience 1</h4>
          <label for="t">Job Title</label><input id="t">
          <label for="c2">City</label><input id="c2">
          <label for="l">Location</label><input id="l">
        </div>
      </div>
      <section><h2>Employment</h2><div><label for="c3">City</label><input id="c3"></div></section>`);
    expect(f('c1').key).toBe('city');
    expect(f('c2').key).toBe('workLocation');
    expect(f('l').key).toBe('workLocation');
    expect(f('c3').key).toBe('workLocation');
    expect(f('t')).toMatchObject({ key: 'jobTitle', entryKind: 'work' });
  });

  it('uses autocomplete, placeholder and name attributes when labels are missing', () => {
    const f = build(`
      <input id="a" autocomplete="given-name">
      <input id="b" name="last_name">
      <input id="c" placeholder="Email address">
      <input id="d" aria-label="Postal / ZIP code">`);
    expect(f('a').key).toBe('firstName');
    expect(f('b').key).toBe('lastName');
    expect(f('c').key).toBe('email');
    expect(f('d').key).toBe('postalCode');
  });

  it('recognises date parts in repeated sections', () => {
    const f = build(`
      <section><h3>Education</h3><div>
        <label for="s">School</label><input id="s">
        <label for="sm">Start date month</label><input id="sm">
        <label for="ey">End date year</label><input id="ey">
        <label for="g">Expected graduation date</label><input id="g" placeholder="MM/YYYY">
      </div></section>`);
    expect(f('s')).toMatchObject({ key: 'school', entryKind: 'education' });
    expect(f('sm')).toMatchObject({ key: 'startDate', datePart: 'month', entryKind: 'education' });
    expect(f('ey')).toMatchObject({ key: 'endDate', datePart: 'year' });
    expect(f('g')).toMatchObject({ key: 'endDate', datePart: 'full' });
  });

  it('treats long or question-mark labels as questions, not profile fields', () => {
    const f = build(`<label for="q">Which country are you currently located in?</label><input id="q">
      <label for="dt">Phone Device Type</label><input id="dt">`);
    expect(f('q')).toMatchObject({ key: null, question: true });
    expect(f('dt').key).toBeNull();
  });
});
