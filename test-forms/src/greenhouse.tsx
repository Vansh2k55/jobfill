/**
 * Simulated Greenhouse job board application (new job-boards.greenhouse.io style).
 * react-select-like comboboxes (typed filter, async school search, selected value rendered outside the input),
 * Education and Employment sections that start with one block and have "Add another", custom questions,
 * a GDPR consent checkbox, a hidden résumé file input, and validation on submit.
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SCHOOLS = ['Northfield Institute of Technology', 'Northfield University', 'Riverside College of Engineering', 'Lakeside State University', 'Other'];
const DEGREES = ['High School', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Master of Business Administration (M.B.A.)', 'Doctor of Philosophy (Ph.D.)', 'Other'];
const DISCIPLINES = ['Computer Science', 'Computer Engineering', 'Electrical Engineering', 'Mathematics', 'Business', 'Other'];
const CITIES = ['Bengaluru, Karnataka, India', 'Bengaluru Rural, Karnataka, India', 'Mumbai, Maharashtra, India', 'Hyderabad, Telangana, India', 'San Francisco, California, United States'];
const COUNTRIES = ['India +91', 'United States +1', 'Canada +1', 'United Kingdom +44'];
const YESNO = ['Yes', 'No'];

interface Edu { uid: number; school: string; degree: string; discipline: string; startMonth: string; startYear: string; endMonth: string; endYear: string }
interface Emp { uid: number; company: string; title: string; startMonth: string; startYear: string; endMonth: string; endYear: string; current: boolean }
interface State {
  firstName: string; lastName: string; preferredName: string; email: string; country: string; phone: string; location: string; resume: string;
  education: Edu[]; employment: Emp[];
  linkedin: string; website: string; qAuth: string; qSponsor: string; qCanada: string; qEligible: string; qRelocate: string; why: string; gdpr: boolean;
}
let uid = 1;
const blankEdu = (): Edu => ({ uid: uid++, school: '', degree: '', discipline: '', startMonth: '', startYear: '', endMonth: '', endYear: '' });
const blankEmp = (): Emp => ({ uid: uid++, company: '', title: '', startMonth: '', startYear: '', endMonth: '', endYear: '', current: false });

/** react-select-alike. The input only holds the search text; the chosen value renders in .select__single-value. */
function Select(p: { id: string; label: string; value: string; onChange: (v: string) => void; options?: string[]; load?: (q: string) => Promise<string[]>; required?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<string[] | null>(p.options ?? null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!p.load) return setOpts((p.options ?? []).filter((o) => o.toLowerCase().includes(q.toLowerCase())));
    if (!q) return setOpts([]);
    setOpts(null);
    let live = true;
    p.load(q).then((r) => live && setOpts(r));
    return () => { live = false; };
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (o: string) => { p.onChange(o); setQ(''); setOpen(false); };
  return (
    <div className="field">
      <label id={`${p.id}-label`} htmlFor={p.id}>{p.label}{p.required && <span className="req"> *</span>}</label>
      <div className="select__container">
        <div className="select__control" onMouseDown={(e) => { if (e.target !== inputRef.current) e.preventDefault(); setOpen(true); inputRef.current?.focus(); }}>
          <div className="select__value-container">
            {p.value && !q && <div className="select__single-value">{p.value}</div>}
            {!p.value && !q && <div className="select__placeholder">Select...</div>}
            <input ref={inputRef} id={p.id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-haspopup="true"
              aria-controls={open ? `${p.id}-listbox` : undefined} aria-labelledby={`${p.id}-label`} aria-required={p.required ? 'true' : undefined}
              autoComplete="off" className="select__input" value={q}
              onChange={(e) => { setQ(e.target.value); setOpen(true); }}
              onKeyDown={(e) => { if (e.key === 'ArrowDown') setOpen(true); if (e.key === 'Escape') setOpen(false); }}
              onBlur={() => { setOpen(false); setQ(''); }} />
          </div>
          <span className="select__indicator">▾</span>
        </div>
        {open && (
          <div id={`${p.id}-listbox`} role="listbox" className="select__menu" onMouseDown={(e) => e.preventDefault()}>
            {opts === null ? <div className="select__menu-notice">Loading...</div>
              : opts.length === 0 ? <div className="select__menu-notice">{p.load && !q ? 'Start typing...' : 'No options'}</div>
              : opts.map((o) => <div key={o} role="option" aria-selected={o === p.value} className="select__option" onClick={() => choose(o)}>{o}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}

const asyncSearch = (list: string[]) => (q: string) =>
  new Promise<string[]>((r) => setTimeout(() => r(list.filter((s) => s.toLowerCase().includes(q.toLowerCase()))), 300));

function Text(p: { id: string; label: string; value: string; onChange: (v: string) => void; required?: boolean; type?: string; multiline?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={p.id}>{p.label}{p.required && <span className="req"> *</span>}</label>
      {p.multiline
        ? <textarea id={p.id} required={p.required} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
        : <input id={p.id} type={p.type ?? 'text'} required={p.required} value={p.value} onChange={(e) => p.onChange(e.target.value)} />}
    </div>
  );
}

function App() {
  const [s, setS] = useState<State>({
    firstName: '', lastName: '', preferredName: '', email: '', country: '', phone: '', location: '', resume: '',
    education: [blankEdu()], employment: [blankEmp()],
    linkedin: '', website: '', qAuth: '', qSponsor: '', qCanada: '', qEligible: '', qRelocate: '', why: '', gdpr: false,
  });
  const [nonce, setNonce] = useState(0);
  const [errors, setErrors] = useState<string[] | null>(null);
  (window as unknown as { __mockState: State }).__mockState = s;
  const set = <K extends keyof State>(k: K) => (v: State[K]) => setS((x) => ({ ...x, [k]: v }));
  const edu = (i: number, patch: Partial<Edu>) => setS((x) => ({ ...x, education: x.education.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  const emp = (i: number, patch: Partial<Emp>) => setS((x) => ({ ...x, employment: x.employment.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const e: string[] = [];
    const need = (v: unknown, n: string) => { if (!v) e.push(`${n} can't be blank`); };
    need(s.firstName, 'First Name'); need(s.lastName, 'Last Name'); need(s.email, 'Email'); need(s.country, 'Country'); need(s.phone, 'Phone');
    need(s.location, 'Location'); need(s.resume, 'Resume/CV');
    s.education.forEach((d, i) => { need(d.school, `School ${i + 1}`); need(d.degree, `Degree ${i + 1}`); need(d.discipline, `Discipline ${i + 1}`); });
    s.employment.forEach((m, i) => {
      need(m.company, `Company ${i + 1}`); need(m.title, `Title ${i + 1}`); need(m.startMonth, `Start month ${i + 1}`);
      if (!/^\d{4}$/.test(m.startYear)) e.push(`Start year ${i + 1} is invalid`);
      if (!m.current && !/^\d{4}$/.test(m.endYear)) e.push(`End year ${i + 1} is invalid`);
    });
    need(s.qAuth, 'US work authorization'); need(s.qSponsor, 'Sponsorship'); need(s.qEligible, 'Eligibility'); need(s.why, 'Why Acme');
    if (!s.gdpr) e.push('Consent is required');
    setErrors(e);
  };

  return (
    <div className="greenhouse">
      <div className="test-controls"><b>Test controls</b> <button id="force-rerender" type="button" onClick={() => setNonce((n) => n + 1)}>Simulate re-render</button></div>
      <h1>Software Engineering Intern</h1>
      <p className="muted">Acme Corp · Bengaluru</p>
      <form id="application-form" className="application--form" onSubmit={submit} noValidate key={nonce}>
        <h2>Apply for this job</h2>
        <Text id="first_name" label="First Name" required value={s.firstName} onChange={set('firstName')} />
        <Text id="last_name" label="Last Name" required value={s.lastName} onChange={set('lastName')} />
        <Text id="preferred_name" label="Preferred First Name" value={s.preferredName} onChange={set('preferredName')} />
        <Text id="email" label="Email" type="email" required value={s.email} onChange={set('email')} />
        <Select id="country" label="Country" required options={COUNTRIES} value={s.country} onChange={set('country')} />
        <Text id="phone" label="Phone" type="tel" required value={s.phone} onChange={set('phone')} />
        <Select id="candidate-location" label="Location (City)" required load={asyncSearch(CITIES)} value={s.location} onChange={set('location')} />
        <div className="field">
          <label htmlFor="resume">Resume/CV<span className="req"> *</span></label>
          <input type="file" id="resume" style={{ display: 'none' }} onChange={(e) => set('resume')(e.target.files?.[0]?.name ?? '')} />
          <button type="button" onClick={() => document.getElementById('resume')!.click()}>Attach</button> {s.resume && <span>{s.resume}</span>}
        </div>

        <div className="section education--section">
          <h3>Education</h3>
          {s.education.map((d, i) => (
            <div key={d.uid} className="entry">
              <Select id={`school--${i}`} label="School" required load={asyncSearch(SCHOOLS)} value={d.school} onChange={(v) => edu(i, { school: v })} />
              <Select id={`degree--${i}`} label="Degree" required options={DEGREES} value={d.degree} onChange={(v) => edu(i, { degree: v })} />
              <Select id={`discipline--${i}`} label="Discipline" required options={DISCIPLINES} value={d.discipline} onChange={(v) => edu(i, { discipline: v })} />
              <div className="row">
                <Select id={`start-month--${i}`} label="Start date month" options={MONTHS} value={d.startMonth} onChange={(v) => edu(i, { startMonth: v })} />
                <Text id={`start-year--${i}`} label="Start date year" value={d.startYear} onChange={(v) => edu(i, { startYear: v })} />
                <Select id={`end-month--${i}`} label="End date month" options={MONTHS} value={d.endMonth} onChange={(v) => edu(i, { endMonth: v })} />
                <Text id={`end-year--${i}`} label="End date year" value={d.endYear} onChange={(v) => edu(i, { endYear: v })} />
              </div>
              {i > 0 && <button type="button" className="link" onClick={() => setS((x) => ({ ...x, education: x.education.filter((_, j) => j !== i) }))}>Remove</button>}
            </div>
          ))}
          <button type="button" className="link" onClick={() => setS((x) => ({ ...x, education: [...x.education, blankEdu()] }))}>Add another</button>
        </div>

        <div className="section employment--section">
          <h3>Employment</h3>
          {s.employment.map((m, i) => (
            <div key={m.uid} className="entry">
              <Text id={`company-name-${i}`} label="Company name" required value={m.company} onChange={(v) => emp(i, { company: v })} />
              <Text id={`title-${i}`} label="Title" required value={m.title} onChange={(v) => emp(i, { title: v })} />
              <div className="row">
                <Select id={`emp-start-month-${i}`} label="Start date month" required options={MONTHS} value={m.startMonth} onChange={(v) => emp(i, { startMonth: v })} />
                <Text id={`emp-start-year-${i}`} label="Start date year" required value={m.startYear} onChange={(v) => emp(i, { startYear: v })} />
                {!m.current && <Select id={`emp-end-month-${i}`} label="End date month" options={MONTHS} value={m.endMonth} onChange={(v) => emp(i, { endMonth: v })} />}
                {!m.current && <Text id={`emp-end-year-${i}`} label="End date year" value={m.endYear} onChange={(v) => emp(i, { endYear: v })} />}
              </div>
              <label className="check"><input type="checkbox" id={`current-role-${i}`} checked={m.current} onChange={(e) => emp(i, { current: e.target.checked })} /> Current role</label>
              {i > 0 && <button type="button" className="link" onClick={() => setS((x) => ({ ...x, employment: x.employment.filter((_, j) => j !== i) }))}>Remove</button>}
            </div>
          ))}
          <button type="button" className="link" onClick={() => setS((x) => ({ ...x, employment: [...x.employment, blankEmp()] }))}>Add another</button>
        </div>

        <div className="section">
          <Text id="question_1001" label="LinkedIn Profile" value={s.linkedin} onChange={set('linkedin')} />
          <Text id="question_1002" label="Website" value={s.website} onChange={set('website')} />
          <Select id="question_1003" label="Are you legally authorized to work in the United States?" required options={YESNO} value={s.qAuth} onChange={set('qAuth')} />
          <Select id="question_1004" label="Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status) to work in the United States?" required options={YESNO} value={s.qSponsor} onChange={set('qSponsor')} />
          <Select id="question_1005" label="Are you authorized to work in Canada?" options={YESNO} value={s.qCanada} onChange={set('qCanada')} />
          <Select id="question_1006" label="Are you eligible to work in the country where this role is based?" required options={YESNO} value={s.qEligible} onChange={set('qEligible')} />
          <Select id="question_1007" label="Are you willing to relocate for this role?" options={YESNO} value={s.qRelocate} onChange={set('qRelocate')} />
          <Text id="question_1008" label="Why do you want to work at Acme?" required multiline value={s.why} onChange={set('why')} />
        </div>
        <div className="section">
          <label className="check"><input type="checkbox" id="gdpr_consent" required checked={s.gdpr} onChange={(e) => set('gdpr')(e.target.checked)} /> I consent to Acme storing and processing my personal data for recruiting purposes.<span className="req"> *</span></label>
        </div>
        {errors && (errors.length
          ? <div role="alert" id="errors" className="errors"><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
          : <p id="submitted" role="status"><b>Application submitted.</b></p>)}
        <button type="submit" className="primary">Submit Application</button>
      </form>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
