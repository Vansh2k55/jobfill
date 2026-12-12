/** "YYYY-MM" (as produced by <input type="month">). Empty string when unknown. */
export type YearMonth = string;

export type DegreeLevel =
  | ''
  | 'high-school'
  | 'diploma'
  | 'associate'
  | 'bachelor'
  | 'master'
  | 'doctorate'
  | 'other';

export interface Education {
  id: string;
  school: string;
  /** Full degree name as you'd write it, e.g. "Bachelor of Technology". */
  degree: string;
  degreeLevel: DegreeLevel;
  fieldOfStudy: string;
  startDate: YearMonth;
  /** Graduation date (actual or expected). */
  endDate: YearMonth;
  expected: boolean;
  gpa: string;
  /** e.g. "10" for a CGPA out of 10, "4" for a US GPA. */
  gpaScale: string;
  location: string;
}

export interface Experience {
  id: string;
  company: string;
  title: string;
  /** Employer's location, e.g. "Hyderabad, India" (not your home city). */
  location: string;
  startDate: YearMonth;
  endDate: YearMonth;
  /** Current role: no end date. */
  current: boolean;
  description: string;
}

export interface Address {
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface Profile {
  firstName: string;
  lastName: string;
  preferredName: string;
  email: string;
  /** e.g. "+91" */
  phoneCountryCode: string;
  /** National number without country code. */
  phone: string;
  address: Address;
  links: { linkedin: string; github: string; portfolio: string };
  education: Education[];
  experience: Experience[];
  skills: string[];
}

export type AnswerCategory = 'work-authorization' | 'sponsorship' | 'general';

export interface SavedAnswer {
  id: string;
  question: string;
  answer: string;
  category: AnswerCategory;
  /** Required for work-authorization / sponsorship answers. */
  country: string;
}

export interface Settings {
  /** Origins (e.g. "https://acme.wd5.myworkdayjobs.com") with auto-fill enabled. */
  autoOrigins: string[];
}

export interface StoredData {
  profile: Profile;
  answers: SavedAnswer[];
  settings: Settings;
}

export interface SummaryItem {
  id: string;
  label: string;
  value?: string;
  reason?: string;
}

export interface FillSummary {
  adapter: string;
  filled: SummaryItem[];
  attention: SummaryItem[];
  /** Fields left alone because they already had a value. */
  kept: number;
  url: string;
}

export function emptyProfile(): Profile {
  return {
    firstName: '',
    lastName: '',
    preferredName: '',
    email: '',
    phoneCountryCode: '',
    phone: '',
    address: { line1: '', line2: '', city: '', state: '', postalCode: '', country: '' },
    links: { linkedin: '', github: '', portfolio: '' },
    education: [],
    experience: [],
    skills: [],
  };
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function emptyEducation(): Education {
  return {
    id: newId(), school: '', degree: '', degreeLevel: '', fieldOfStudy: '', startDate: '', endDate: '',
    expected: false, gpa: '', gpaScale: '', location: '',
  };
}

export function emptyExperience(): Experience {
  return { id: newId(), company: '', title: '', location: '', startDate: '', endDate: '', current: false, description: '' };
}
