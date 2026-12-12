/**
 * Simulated Workday application ("Acme Corp - Software Engineering Intern").
 * Mirrors the structures the extension relies on: data-automation-id attributes, button+listbox dropdowns
 * rendered in a portal, search "prompts" that query on Enter and show selected pills, MM/YYYY segmented dates,
 * repeated Work Experience / Education groups with Add / Add Another, and per-step validation on
 * "Save and Continue". Everything is a React controlled component.
 *
 * URL options: ?resumeParsed=1 pre-creates experience blocks the way Workday does after parsing a résumé.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';

const STEPS = ['My Information', 'My Experience', 'Application Questions', 'Voluntary Disclosures', 'Review'];

interface Work { uid: number; jobTitle: string; company: string; location: string; current: boolean; fromM: string; fromY: string; toM: string; toY: string; description: string }
interface Edu { uid: number; school: string[]; degree: string; fieldOfStudy: string[]; gpa: string; firstYear: string; lastYear: string }
interface State {
  step: number;
  hear: string[]; previousWorker: string; country: string; firstName: string; lastName: string;
  address1: string; city: string; state: string; postal: string; email: string; deviceType: string; phoneCode: string; phone: string;
  work: Work[]; edu: Edu[]; skills: string[]; resume: string; linkedin: string;
  qAuth: string; qSponsor: string; qEligible: string;
  gender: string; consent: boolean; submitted: boolean;
}

let uid = 1;
const blankWork = (): Work => ({ uid: uid++, jobTitle: '', company: '', location: '', current: false, fromM: '', fromY: '', toM: '', toY: '', description: '' });
const blankEdu = (): Edu => ({ uid: uid++, school: [], degree: '', fieldOfStudy: [], gpa: '', firstYear: '', lastYear: '' });

const params = new URLSearchParams(location.search);
const initial: State = {
  step: 0, hear: [], previousWorker: '', country: '', firstName: '', lastName: '', address1: '', city: '', state: '', postal: '',
  email: '', deviceType: '', phoneCode: '', phone: '',
  work: params.get('resumeParsed')
    ? [
        { ...blankWork(), company: 'Acme Robotics Pvt Ltd', jobTitle: 'Software Engineering Intern', fromM: '05', fromY: '2026' },
        { ...blankWork(), company: 'Globex Student Club', jobTitle: 'Volunteer' },
      ]
    : [blankWork()],
  edu: [], skills: [], resume: '', linkedin: '', qAuth: '', qSponsor: '', qEligible: '', gender: '', consent: false, submitted: false,
};

const SCHOOLS = ['Northfield Institute of Technology', 'Northfield University', 'Riverside College of Engineering', 'Lakeside State University'];
const FIELDS = ['Computer Science', 'Computer Engineering', 'Electrical Engineering', 'Mathematics', 'Mechanical Engineering'];
const SKILLS = ['Python', 'TypeScript', 'JavaScript', 'React', 'SQL', 'Machine Learning', 'Java', 'C++'];
const HEAR = ['LinkedIn', 'Company Website', 'Job Board', 'Referral', 'University Career Fair'];
const DEGREES = ['High School Diploma', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Doctorate'];
const YESNO = ['Yes', 'No'];

function Req({ on }: { on?: boolean }) {
  return on ? <abbr title="required">*</abbr> : null;
}

function TextField(p: { id: string; aid: string; label: string; value: string; onChange: (v: string) => void; required?: boolean; multiline?: boolean }) {
  return (
    <div data-automation-id={`formField-${p.aid}`} className="field">
      <label htmlFor={p.id}>{p.label}<Req on={p.required} /></label>
      {p.multiline ? (
        <textarea id={p.id} data-automation-id={p.aid} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input id={p.id} type="text" data-automation-id={p.aid} aria-required={p.required ? 'true' : undefined} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
      )}
    </div>
  );
}

function Dropdown(p: { id: string; aid: string; label: string; value: string; options: string[]; onChange: (v: string) => void; required?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!t.closest(`#${p.id}-popup`) && t !== btn.current) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, p.id]);
  const toggle = () => {
    const r = btn.current!.getBoundingClientRect();
    setPos({ top: r.bottom + window.scrollY, left: r.left + window.scrollX, width: r.width });
    setOpen((o) => !o);
  };
  return (
    <div data-automation-id={`formField-${p.aid}`} className="field">
      <label id={`${p.id}-label`}>{p.label}<Req on={p.required} /></label>
      <button type="button" ref={btn} id={p.id} data-automation-id={p.aid} aria-haspopup="listbox" aria-expanded={open}
        aria-labelledby={`${p.id}-label`} aria-required={p.required ? 'true' : undefined} className="dropdown"
        onClick={toggle} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
        {p.value || 'Select One'}
      </button>
      {open &&
        createPortal(
          <ul role="listbox" id={`${p.id}-popup`} data-automation-id="dropdownList" className="popup" style={{ top: pos.top, left: pos.left, minWidth: pos.width }}>
            {p.options.map((o) => (
              <li key={o} role="option" aria-selected={o === p.value} data-automation-id="promptOption" onClick={() => { p.onChange(o); setOpen(false); }}>{o}</li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}

/** Workday "prompt": type, press Enter, results load asynchronously, picked values show as pills. */
function Prompt(p: { id: string; aid: string; label: string; value: string[]; source: string[]; onChange: (v: string[]) => void; multi?: boolean; required?: boolean }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<string[] | null>(null);
  const search = () => {
    const query = q.trim().toLowerCase();
    setTimeout(() => setResults(p.source.filter((s) => query && s.toLowerCase().includes(query))), 250);
  };
  const pick = (v: string) => {
    p.onChange(p.multi ? [...p.value.filter((x) => x !== v), v] : [v]);
    setQ('');
    setResults(null);
  };
  return (
    <div data-automation-id={`formField-${p.aid}`} className="field">
      <label htmlFor={p.id}>{p.label}<Req on={p.required} /></label>
      <div data-automation-id="multiSelectContainer" className="prompt">
        {p.value.map((v) => (
          <span key={v} data-automation-id="selectedItem" className="pill">{v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => p.onChange(p.value.filter((x) => x !== v))}>×</button>
          </span>
        ))}
        <input id={p.id} data-automation-id="searchBox" role="combobox" aria-autocomplete="list" aria-expanded={!!results}
          aria-controls={results ? `${p.id}-results` : undefined} aria-required={p.required ? 'true' : undefined}
          placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); search(); }
            if (e.key === 'Escape') setResults(null);
          }}
          onBlur={() => setTimeout(() => setResults(null), 200)} />
      </div>
      {results && (
        <ul role="listbox" id={`${p.id}-results`} className="popup inline">
          {results.length ? results.map((r) => (
            <li key={r} role="option" data-automation-id="promptOption" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>{r}</li>
          )) : <li className="empty">No Items.</li>}
        </ul>
      )}
    </div>
  );
}

function DateField(p: { id: string; aid: string; label: string; month?: string; year: string; onMonth?: (v: string) => void; onYear: (v: string) => void; required?: boolean }) {
  const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n);
  return (
    <div data-automation-id={`formField-${p.aid}`} className="field">
      <label id={`${p.id}-label`}>{p.label}<Req on={p.required} /></label>
      <div role="group" aria-labelledby={`${p.id}-label`} data-automation-id="dateInputWrapper" className="date">
        {p.onMonth && (
          <>
            <input id={`${p.id}-month`} data-automation-id="dateSectionMonth-input" aria-label="Month" placeholder="MM" inputMode="numeric"
              value={p.month} onChange={(e) => p.onMonth!(digits(e.target.value, 2))} />
            <span>/</span>
          </>
        )}
        <input id={`${p.id}-year`} data-automation-id="dateSectionYear-input" aria-label="Year" placeholder="YYYY" inputMode="numeric"
          value={p.year} onChange={(e) => p.onYear(digits(e.target.value, 4))} />
      </div>
    </div>
  );
}

function Section(p: { id: string; title: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={p.id} className="section">
      <h3 id={p.id}>{p.title}</h3>
      {p.children}
    </div>
  );
}

function App() {
  const [s, setS] = useState<State>(initial);
  const [nonce, setNonce] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  (window as unknown as { __mockState: State }).__mockState = s;
  const set = <K extends keyof State>(k: K) => (v: State[K]) => setS((x) => ({ ...x, [k]: v }));
  const setWork = (i: number, patch: Partial<Work>) => setS((x) => ({ ...x, work: x.work.map((w, j) => (j === i ? { ...w, ...patch } : w)) }));
  const setEdu = (i: number, patch: Partial<Edu>) => setS((x) => ({ ...x, edu: x.edu.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));

  const validate = (): string[] => {
    const e: string[] = [];
    const need = (v: unknown, name: string) => { if (!v || (Array.isArray(v) && !v.length)) e.push(`${name} is required`); };
    const month = (v: string, name: string) => { if (!/^(0?[1-9]|1[0-2])$/.test(v)) e.push(`${name}: enter a valid month`); };
    const year = (v: string, name: string) => { if (!/^\d{4}$/.test(v)) e.push(`${name}: enter a valid year`); };
    if (s.step === 0) {
      need(s.hear, 'How Did You Hear About Us?'); need(s.previousWorker, 'Previously worked here'); need(s.country, 'Country');
      need(s.firstName, 'First Name'); need(s.lastName, 'Last Name'); need(s.address1, 'Address Line 1'); need(s.city, 'City');
      need(s.state, 'State'); need(s.postal, 'Postal Code'); need(s.email, 'Email Address'); need(s.deviceType, 'Phone Device Type');
      need(s.phoneCode, 'Country Phone Code'); need(s.phone, 'Phone Number');
    }
    if (s.step === 1) {
      s.work.forEach((w, i) => {
        const n = `Work Experience ${i + 1}`;
        need(w.jobTitle, `${n} Job Title`); need(w.company, `${n} Company`);
        month(w.fromM, `${n} From`); year(w.fromY, `${n} From`);
        if (!w.current) { month(w.toM, `${n} To`); year(w.toY, `${n} To`); }
      });
      s.edu.forEach((d, i) => { need(d.school, `Education ${i + 1} School`); need(d.degree, `Education ${i + 1} Degree`); });
      need(s.resume, 'Resume/CV');
    }
    if (s.step === 2) { need(s.qAuth, 'Work authorization'); need(s.qSponsor, 'Sponsorship'); need(s.qEligible, 'Eligibility'); }
    if (s.step === 3) { if (!s.consent) e.push('You must accept the terms'); }
    return e;
  };
  const next = () => {
    const e = validate();
    setErrors(e);
    if (!e.length) setS((x) => ({ ...x, step: x.step + 1 }));
  };

  return (
    <div data-automation-id="applyFlowPage" className="workday">
      <div className="test-controls" data-testid="controls">
        <b>Test controls</b> <button id="force-rerender" type="button" onClick={() => setNonce((n) => n + 1)}>Simulate re-render</button>
        <span> Step {s.step + 1} / {STEPS.length}</span>
      </div>
      <h1>Acme Corp · Software Engineering Intern</h1>
      <ol className="progress">{STEPS.map((t, i) => <li key={t} className={i === s.step ? 'active' : ''}>{t}</li>)}</ol>
      <h2 data-automation-id="pageHeader">{STEPS[s.step]}</h2>
      {errors.length > 0 && (
        <div role="alert" data-automation-id="errorBanner" className="errors"><b>Errors Found</b><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
      )}
      <div key={`${s.step}-${nonce}`} className="step">
        {s.step === 0 && (
          <>
            <Prompt id="source--source" aid="source" label="How Did You Hear About Us?" required value={s.hear} source={HEAR} onChange={set('hear')} />
            <fieldset data-automation-id="formField-candidateIsPreviousWorker" className="field">
              <legend>Have you previously worked for Acme Corp as an employee or contractor?<Req on /></legend>
              {YESNO.map((o) => (
                <label key={o} className="radio"><input type="radio" name="previousWorker" value={o} checked={s.previousWorker === o} onChange={() => set('previousWorker')(o)} /> {o}</label>
              ))}
            </fieldset>
            <Dropdown id="country--country" aid="countryDropdown" label="Country" required value={s.country} options={['India', 'United States of America', 'Canada', 'United Kingdom']} onChange={set('country')} />
            <div data-automation-id="legalNameSection">
              <h3>Legal Name</h3>
              <TextField id="name--legalName--firstName" aid="legalNameSection_firstName" label="First Name" required value={s.firstName} onChange={set('firstName')} />
              <TextField id="name--legalName--lastName" aid="legalNameSection_lastName" label="Last Name" required value={s.lastName} onChange={set('lastName')} />
            </div>
            <div data-automation-id="addressSection">
              <h3>Address</h3>
              <TextField id="address--addressLine1" aid="addressSection_addressLine1" label="Address Line 1" required value={s.address1} onChange={set('address1')} />
              <TextField id="address--city" aid="addressSection_city" label="City" required value={s.city} onChange={set('city')} />
              <Dropdown id="address--countryRegion" aid="addressSection_countryRegion" label="State" required value={s.state} options={['Karnataka', 'Maharashtra', 'Telangana', 'Tamil Nadu']} onChange={set('state')} />
              <TextField id="address--postalCode" aid="addressSection_postalCode" label="Postal Code" required value={s.postal} onChange={set('postal')} />
            </div>
            <TextField id="emailAddress--emailAddress" aid="email" label="Email Address" required value={s.email} onChange={set('email')} />
            <Dropdown id="phoneNumber--phoneType" aid="phone-device-type" label="Phone Device Type" required value={s.deviceType} options={['Mobile', 'Landline']} onChange={set('deviceType')} />
            <Dropdown id="phoneNumber--countryPhoneCode" aid="countryPhoneCode" label="Country Phone Code" required value={s.phoneCode} options={['India (+91)', 'United States of America (+1)', 'Canada (+1)', 'United Kingdom (+44)']} onChange={set('phoneCode')} />
            <TextField id="phoneNumber--phoneNumber" aid="phone-number" label="Phone Number" required value={s.phone} onChange={set('phone')} />
          </>
        )}
        {s.step === 1 && (
          <>
            <Section id="Work-Experience-section" title="Work Experience">
              {s.work.map((w, i) => (
                <div key={w.uid} role="group" aria-labelledby={`Work-Experience-${i + 1}-panel`} data-automation-id={`workExperience-${i + 1}`} className="block">
                  <div className="block-head">
                    <h4 id={`Work-Experience-${i + 1}-panel`}>Work Experience {i + 1}</h4>
                    <button type="button" aria-label={`Delete Work Experience ${i + 1}`} onClick={() => setS((x) => ({ ...x, work: x.work.filter((_, j) => j !== i) }))}>Delete</button>
                  </div>
                  <TextField id={`workExperience-${i + 1}--jobTitle`} aid="jobTitle" label="Job Title" required value={w.jobTitle} onChange={(v) => setWork(i, { jobTitle: v })} />
                  <TextField id={`workExperience-${i + 1}--companyName`} aid="company" label="Company" required value={w.company} onChange={(v) => setWork(i, { company: v })} />
                  <TextField id={`workExperience-${i + 1}--location`} aid="location" label="Location" value={w.location} onChange={(v) => setWork(i, { location: v })} />
                  <div data-automation-id="formField-currentlyWorkHere" className="field check">
                    <input type="checkbox" id={`workExperience-${i + 1}--currentlyWorkHere`} data-automation-id="currentlyWorkHere" checked={w.current} onChange={(e) => setWork(i, { current: e.target.checked })} />
                    <label htmlFor={`workExperience-${i + 1}--currentlyWorkHere`}>I currently work here</label>
                  </div>
                  <DateField id={`workExperience-${i + 1}--startDate`} aid="startDate" label="From" required month={w.fromM} year={w.fromY} onMonth={(v) => setWork(i, { fromM: v })} onYear={(v) => setWork(i, { fromY: v })} />
                  {!w.current && (
                    <DateField id={`workExperience-${i + 1}--endDate`} aid="endDate" label="To" required month={w.toM} year={w.toY} onMonth={(v) => setWork(i, { toM: v })} onYear={(v) => setWork(i, { toY: v })} />
                  )}
                  <TextField id={`workExperience-${i + 1}--roleDescription`} aid="description" label="Role Description" multiline value={w.description} onChange={(v) => setWork(i, { description: v })} />
                </div>
              ))}
              <button type="button" data-automation-id="Add" aria-label={s.work.length ? 'Add Another Work Experience' : 'Add Work Experience'}
                onClick={() => setTimeout(() => setS((x) => ({ ...x, work: [...x.work, blankWork()] })), 150)}>
                {s.work.length ? 'Add Another' : 'Add'}
              </button>
            </Section>
            <Section id="Education-section" title="Education">
              {s.edu.map((d, i) => (
                <div key={d.uid} role="group" aria-labelledby={`Education-${i + 1}-panel`} data-automation-id={`education-${i + 1}`} className="block">
                  <div className="block-head">
                    <h4 id={`Education-${i + 1}-panel`}>Education {i + 1}</h4>
                    <button type="button" aria-label={`Delete Education ${i + 1}`} onClick={() => setS((x) => ({ ...x, edu: x.edu.filter((_, j) => j !== i) }))}>Delete</button>
                  </div>
                  <Prompt id={`education-${i + 1}--school`} aid="school" label="School or University" required value={d.school} source={SCHOOLS} onChange={(v) => setEdu(i, { school: v })} />
                  <Dropdown id={`education-${i + 1}--degree`} aid="degree" label="Degree" required value={d.degree} options={DEGREES} onChange={(v) => setEdu(i, { degree: v })} />
                  <Prompt id={`education-${i + 1}--fieldOfStudy`} aid="fieldOfStudy" label="Field of Study" value={d.fieldOfStudy} source={FIELDS} onChange={(v) => setEdu(i, { fieldOfStudy: v })} />
                  <TextField id={`education-${i + 1}--gradeAverage`} aid="gpa" label="Overall Result (GPA)" value={d.gpa} onChange={(v) => setEdu(i, { gpa: v })} />
                  <DateField id={`education-${i + 1}--firstYearAttended`} aid="firstYearAttended" label="First Year Attended" year={d.firstYear} onYear={(v) => setEdu(i, { firstYear: v })} />
                  <DateField id={`education-${i + 1}--lastYearAttended`} aid="lastYearAttended" label="Last Year Attended (Actual or Expected)" year={d.lastYear} onYear={(v) => setEdu(i, { lastYear: v })} />
                </div>
              ))}
              <button type="button" data-automation-id="Add" aria-label={s.edu.length ? 'Add Another Education' : 'Add Education'}
                onClick={() => setTimeout(() => setS((x) => ({ ...x, edu: [...x.edu, blankEdu()] })), 150)}>
                {s.edu.length ? 'Add Another' : 'Add'}
              </button>
            </Section>
            <Section id="Skills-section" title="Skills">
              <Prompt id="skills--skills" aid="skills" label="Skills" multi value={s.skills} source={SKILLS} onChange={set('skills')} />
            </Section>
            <Section id="Resume-section" title="Resume/CV">
              <div data-automation-id="formField-resume" className="field">
                <label htmlFor="resumeAttachments--attachments">Resume/CV<Req on /></label>
                <input type="file" id="resumeAttachments--attachments" data-automation-id="file-upload-input-ref" style={{ display: 'none' }}
                  onChange={(e) => set('resume')(e.target.files?.[0]?.name ?? '')} />
                <button type="button" data-automation-id="select-files" onClick={() => document.getElementById('resumeAttachments--attachments')!.click()}>Select files</button>
                {s.resume && <span data-automation-id="file-upload-successful"> {s.resume}</span>}
              </div>
            </Section>
            <Section id="Social-section" title="Social Network URLs">
              <TextField id="socialNetworkAccounts--linkedInAccount" aid="linkedinQuestion" label="LinkedIn" value={s.linkedin} onChange={set('linkedin')} />
            </Section>
          </>
        )}
        {s.step === 2 && (
          <>
            <Dropdown id="primaryQuestionnaire--q1" aid="q1" required label="Are you legally authorized to work in the United States?" value={s.qAuth} options={YESNO} onChange={set('qAuth')} />
            <Dropdown id="primaryQuestionnaire--q2" aid="q2" required label="Will you now or in the future require sponsorship for an employment visa (e.g. H-1B) to work in the United States?" value={s.qSponsor} options={YESNO} onChange={set('qSponsor')} />
            <Dropdown id="primaryQuestionnaire--q3" aid="q3" required label="Are you legally eligible to work in the country where this position is located?" value={s.qEligible} options={YESNO} onChange={set('qEligible')} />
          </>
        )}
        {s.step === 3 && (
          <>
            <Dropdown id="personalInfoUS--gender" aid="gender" label="Gender" value={s.gender} options={['Male', 'Female', 'Non-binary', 'I do not wish to answer']} onChange={set('gender')} />
            <div data-automation-id="formField-agreementCheckbox" className="field check">
              <input type="checkbox" id="termsAndConditions--acceptTermsAndAgreements" aria-required="true" checked={s.consent} onChange={(e) => set('consent')(e.target.checked)} />
              <label htmlFor="termsAndConditions--acceptTermsAndAgreements">I have read and consent to the Terms and Conditions<Req on /></label>
            </div>
          </>
        )}
        {s.step === 4 && (
          <div className="review">
            <p>Review your application, then submit.</p>
            <pre>{JSON.stringify({ ...s, step: undefined }, null, 2)}</pre>
            {s.submitted ? <p id="submitted"><b>Application submitted.</b></p> : null}
          </div>
        )}
      </div>
      <div className="nav">
        {s.step > 0 && <button type="button" data-automation-id="bottom-navigation-back-button" onClick={() => { setErrors([]); setS((x) => ({ ...x, step: x.step - 1 })); }}>Back</button>}
        {s.step < 4 ? (
          <button type="button" data-automation-id="bottom-navigation-next-button" className="primary" onClick={next}>Save and Continue</button>
        ) : (
          <button type="button" data-automation-id="bottom-navigation-submit-button" className="primary" onClick={() => set('submitted')(true)}>Submit</button>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
