import { emptyProfile, type Profile, type SavedAnswer, type Settings, type StoredData } from './types';

/** Everything lives in chrome.storage.local: on this device only, never synced or sent anywhere. */
export async function loadAll(): Promise<StoredData> {
  const raw = await chrome.storage.local.get(['profile', 'answers', 'settings']);
  return {
    profile: mergeProfile(raw.profile as Partial<Profile> | undefined),
    answers: Array.isArray(raw.answers) ? (raw.answers as SavedAnswer[]) : [],
    settings: { autoOrigins: [], ...(raw.settings as Partial<Settings> | undefined) },
  };
}

export function mergeProfile(p: Partial<Profile> | undefined): Profile {
  const base = emptyProfile();
  if (!p) return base;
  return {
    ...base,
    ...p,
    address: { ...base.address, ...(p.address ?? {}) },
    links: { ...base.links, ...(p.links ?? {}) },
    education: p.education ?? [],
    experience: p.experience ?? [],
    skills: p.skills ?? [],
  };
}

export async function saveProfile(profile: Profile): Promise<void> {
  await chrome.storage.local.set({ profile });
}

export async function saveAnswers(answers: SavedAnswer[]): Promise<void> {
  await chrome.storage.local.set({ answers });
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ settings });
}
