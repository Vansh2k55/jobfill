import { loadAll, mergeProfile, saveAnswers, saveProfile, saveSettings } from '../shared/storage';
import {
  emptyEducation,
  emptyExperience,
  newId,
  type AnswerCategory,
  type DegreeLevel,
  type Profile,
  type SavedAnswer,
  type Settings,
} from '../shared/types';

let profile: Profile;
let answers: SavedAnswer[];
let settings: Settings;

const app = document.getElementById('app')!;
const status = document.getElementById('status')!;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Array<Node | string | null>) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) (n as unknown as Record<string, unknown>)[k] = v;
    else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  n.append(...(kids.filter(Boolean) as Array<Node | string>));
  return n;
}

function field(label: string, value: string, set: (v: string) => void, opts: { type?: string; wide?: boolean; placeholder?: string; disabled?: boolean } = {}) {
  const input =
    opts.type === 'textarea'
      ? h('textarea', { value, placeholder: opts.placeholder ?? '' })
      : h('input', { type: opts.type ?? 'text', value, placeholder: opts.placeholder ?? '', disabled: !!opts.disabled });
  input.addEventListener('input', () => {
    set((input as HTMLInputElement).value);
    dirty();
  });
  return h('label', { class: `f${opts.wide ? ' wide' : ''}` }, label, input);
}

function select<T extends string>(label: string, value: T, options: Array<[T, string]>, set: (v: T) => void) {
  const s = h('select', {}, ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  s.addEventListener('change', () => {
    set(s.value as T);
    dirty();
  });
  return h('label', { class: 'f' }, label, s);
}

function check(label: string, value: boolean, set: (v: boolean) => void) {
  const c = h('input', { type: 'checkbox', checked: value });
  c.addEventListener('change', () => {
    set(c.checked);
    dirty();
    render();
  });
  return h('label', { class: 'c' }, c, label);
}

function dirty() {
  status.textContent = 'Unsaved changes';
  status.className = '';
}

function moveButtons<T>(list: T[], i: number) {
  const up = h('button', { type: 'button', title: 'Move up', disabled: i === 0 }, '↑');
  up.onclick = () => {
    [list[i - 1], list[i]] = [list[i], list[i - 1]];
    dirty();
    render();
  };
  const down = h('button', { type: 'button', title: 'Move down', disabled: i === list.length - 1 }, '↓');
  down.onclick = () => {
    [list[i + 1], list[i]] = [list[i], list[i + 1]];
    dirty();
    render();
  };
  const del = h('button', { type: 'button', class: 'danger' }, 'Remove');
  del.onclick = () => {
    list.splice(i, 1);
    dirty();
    render();
  };
  return h('div', { class: 'btns' }, up, down, del);
}

const DEGREE_LEVELS: Array<[DegreeLevel, string]> = [
  ['', '—'], ['high-school', 'High school'], ['diploma', 'Diploma'], ['associate', 'Associate'],
  ['bachelor', "Bachelor's"], ['master', "Master's"], ['doctorate', 'Doctorate / PhD'], ['other', 'Other'],
];

const CATEGORIES: Array<[AnswerCategory, string]> = [
  ['general', 'General question'],
  ['work-authorization', 'Work authorization'],
  ['sponsorship', 'Visa sponsorship'],
];

function render() {
  const p = profile;
  const scrollY = window.scrollY;
  app.replaceChildren(
    h('section', { class: 'card' },
      h('h2', {}, 'Contact'),
      h('div', { class: 'grid' },
        field('First name', p.firstName, (v) => (p.firstName = v)),
        field('Last name', p.lastName, (v) => (p.lastName = v)),
        field('Preferred name', p.preferredName, (v) => (p.preferredName = v)),
        field('Email', p.email, (v) => (p.email = v), { type: 'email' }),
        field('Phone country code', p.phoneCountryCode, (v) => (p.phoneCountryCode = v), { placeholder: '+91' }),
        field('Phone number (without country code)', p.phone, (v) => (p.phone = v), { type: 'tel' }),
      )),
    h('section', { class: 'card' },
      h('h2', {}, 'Address'),
      h('div', { class: 'grid' },
        field('Address line 1', p.address.line1, (v) => (p.address.line1 = v), { wide: true }),
        field('Address line 2', p.address.line2, (v) => (p.address.line2 = v), { wide: true }),
        field('City', p.address.city, (v) => (p.address.city = v)),
        field('State / province', p.address.state, (v) => (p.address.state = v)),
        field('Postal code', p.address.postalCode, (v) => (p.address.postalCode = v)),
        field('Country', p.address.country, (v) => (p.address.country = v), { placeholder: 'India' }),
      )),
    h('section', { class: 'card' },
      h('h2', {}, 'Links'),
      h('div', { class: 'grid' },
        field('LinkedIn', p.links.linkedin, (v) => (p.links.linkedin = v), { type: 'url' }),
        field('GitHub', p.links.github, (v) => (p.links.github = v), { type: 'url' }),
        field('Portfolio / website', p.links.portfolio, (v) => (p.links.portfolio = v), { type: 'url' }),
      )),
    h('section', { class: 'card' },
      h('h2', {}, 'Education'),
      h('p', { class: 'hint' }, 'Most recent first. CGPA is entered with its scale; forms without a scale field get “8.7/10”.'),
      ...p.education.map((e, i) =>
        h('div', { class: 'entry' },
          h('div', { class: 'entry-head' }, h('h3', {}, e.school || `Education ${i + 1}`), moveButtons(p.education, i)),
          h('div', { class: 'grid' },
            field('School / university', e.school, (v) => (e.school = v), { wide: true }),
            field('Degree (full name)', e.degree, (v) => (e.degree = v), { placeholder: 'Bachelor of Technology' }),
            select('Degree level', e.degreeLevel, DEGREE_LEVELS, (v) => (e.degreeLevel = v)),
            field('Field of study / major', e.fieldOfStudy, (v) => (e.fieldOfStudy = v)),
            field('Location', e.location, (v) => (e.location = v)),
            field('Start', e.startDate, (v) => (e.startDate = v), { type: 'month' }),
            field(e.expected ? 'Expected graduation' : 'Graduation', e.endDate, (v) => (e.endDate = v), { type: 'month' }),
            check('Graduation date is expected (still studying)', e.expected, (v) => (e.expected = v)),
            field('GPA / CGPA', e.gpa, (v) => (e.gpa = v), { placeholder: '8.7' }),
            field('Out of (scale)', e.gpaScale, (v) => (e.gpaScale = v), { placeholder: '10' }),
          ))),
      addButton('Add education', () => p.education.push(emptyEducation()))),
    h('section', { class: 'card' },
      h('h2', {}, 'Work experience & internships'),
      h('p', { class: 'hint' }, 'Most recent first. Location is the employer’s location, not your home city.'),
      ...p.experience.map((w, i) =>
        h('div', { class: 'entry' },
          h('div', { class: 'entry-head' }, h('h3', {}, [w.title, w.company].filter(Boolean).join(' @ ') || `Experience ${i + 1}`), moveButtons(p.experience, i)),
          h('div', { class: 'grid' },
            field('Company', w.company, (v) => (w.company = v)),
            field('Job title', w.title, (v) => (w.title = v)),
            field('Location', w.location, (v) => (w.location = v), { placeholder: 'Hyderabad, Telangana, India' }),
            field('Start', w.startDate, (v) => (w.startDate = v), { type: 'month' }),
            field('End', w.current ? '' : w.endDate, (v) => (w.endDate = v), { type: 'month', disabled: w.current }),
            check('I currently work here (no end date)', w.current, (v) => {
              w.current = v;
              if (v) w.endDate = '';
            }),
            field('Description', w.description, (v) => (w.description = v), { type: 'textarea', wide: true }),
          ))),
      addButton('Add experience / internship', () => p.experience.push(emptyExperience()))),
    h('section', { class: 'card' },
      h('h2', {}, 'Skills'),
      field('Comma-separated', p.skills.join(', '), (v) => (p.skills = v.split(',').map((s) => s.trim()).filter(Boolean)), { type: 'textarea', wide: true })),
    h('section', { class: 'card' },
      h('h2', {}, 'Saved answers'),
      h('p', { class: 'hint' },
        'Used only when a question on the page matches what you saved here. Work-authorization and sponsorship answers also need the same country; anything ambiguous is left for you.'),
      ...answers.map((a, i) =>
        h('div', { class: 'entry' },
          h('div', { class: 'entry-head' }, h('h3', {}, `Answer ${i + 1}`), moveButtons(answers, i)),
          h('div', { class: 'grid' },
            field('Question as you saw it', a.question, (v) => (a.question = v), { wide: true, placeholder: 'Are you legally authorized to work in the United States?' }),
            select('Type', a.category, CATEGORIES, (v) => {
              a.category = v;
              render();
            }),
            a.category === 'general' ? null : field('Country (required)', a.country, (v) => (a.country = v), { placeholder: 'United States' }),
            field('Your answer', a.answer, (v) => (a.answer = v), { placeholder: 'Yes' }),
          ))),
      addButton('Add saved answer', () => answers.push({ id: newId(), question: '', answer: '', category: 'general', country: '' }))),
    h('section', { class: 'card' },
      h('h2', {}, 'Sites with automatic fill'),
      settings.autoOrigins.length
        ? h('ul', {}, ...settings.autoOrigins.map((o) => {
            const rm = h('button', { type: 'button', class: 'danger' }, 'Turn off');
            rm.onclick = async () => {
              settings.autoOrigins = settings.autoOrigins.filter((x) => x !== o);
              await saveSettings(settings);
              await chrome.scripting.unregisterContentScripts({ ids: [`auto-${o.replace(/[^a-z0-9]/gi, '_')}`] }).catch(() => undefined);
              await chrome.permissions.remove({ origins: [`${o}/*`] }).catch(() => undefined);
              render();
            };
            return h('li', {}, `${o} `, rm);
          }))
        : h('p', { class: 'muted' }, 'None. Turn it on per site from the toolbar popup.')),
  );
  window.scrollTo(0, scrollY);
}

function addButton(text: string, add: () => void) {
  const b = h('button', { type: 'button' }, `+ ${text}`);
  b.onclick = () => {
    add();
    dirty();
    render();
  };
  return b;
}

function validate(): string | null {
  for (const a of answers) {
    if (!a.question.trim() || !a.answer.trim()) return 'Every saved answer needs a question and an answer.';
    if (a.category !== 'general' && !a.country.trim()) return 'Work-authorization and sponsorship answers need a country.';
  }
  for (const w of profile.experience) if (!w.current && w.startDate && w.endDate && w.endDate < w.startDate) return `End date is before start date for ${w.company || 'an experience entry'}.`;
  return null;
}

async function save() {
  const err = validate();
  if (err) {
    status.textContent = err;
    status.className = 'err';
    return;
  }
  for (const w of profile.experience) if (w.current) w.endDate = '';
  await saveProfile(profile);
  await saveAnswers(answers);
  status.textContent = 'Saved on this device.';
  status.className = 'ok';
}

document.getElementById('save')!.onclick = save;
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    void save();
  }
});
document.getElementById('export')!.onclick = () => {
  const blob = new Blob([JSON.stringify({ profile, answers }, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'jobfill-profile.json' });
  a.click();
};
document.getElementById('import')!.addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    profile = mergeProfile(data.profile ?? data);
    answers = Array.isArray(data.answers) ? data.answers : answers;
    render();
    dirty();
    status.textContent = 'Imported — review and press Save.';
  } catch {
    status.textContent = 'That file is not a JobFill JSON export.';
    status.className = 'err';
  }
});

void loadAll().then((d) => {
  profile = d.profile;
  answers = d.answers;
  settings = d.settings;
  render();
});
