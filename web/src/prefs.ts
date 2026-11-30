import { useSyncExternalStore } from 'react';

/** Display and playback preferences remembered on this device. */
export type Prefs = {
  titleLanguage: 'en' | 'ro';
  subtitleLanguage: 'ro' | 'en' | 'off';
  subtitleSize: 'normal' | 'large' | 'xlarge';
  subtitleBackground: 'solid' | 'shadow' | 'none';
  autoplayNext: boolean;
};
const defaults: Prefs = { titleLanguage: 'ro', subtitleLanguage: 'ro', subtitleSize: 'normal', subtitleBackground: 'solid', autoplayNext: true };
const key = 'crimsonfin.prefs';
const listeners = new Set<() => void>();

function load(): Prefs {
  try {
    const stored = { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') };
    const selected = typeof stored.subtitleLanguage === 'string' ? stored.subtitleLanguage : '';
    const titleLanguage = stored.titleLanguage === 'en' ? 'en' : 'ro';
    return { ...stored, titleLanguage,
      subtitleLanguage: selected === 'off' ? 'off' : supportedSubtitleLanguage(selected) ?? titleLanguage };
  } catch { return { ...defaults }; }
}
export function getPrefs() { return current; }
export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch };
  try { localStorage.setItem(key, JSON.stringify(current)); } catch {}
  listeners.forEach(l => l());
}
export function usePrefs(): Prefs {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}

/** ISO 639-1/639-2 codes that mean the same language (Jellyfin reports either). */
const aliases: Record<string, string[]> = {
  ro: ['ro', 'ron', 'rum', 'ro-ro'], en: ['en', 'eng'], fr: ['fr', 'fra', 'fre'], de: ['de', 'deu', 'ger'],
  es: ['es', 'spa'], it: ['it', 'ita'], hu: ['hu', 'hun'], ja: ['ja', 'jpn'], pt: ['pt', 'por'], ru: ['ru', 'rus']
};
/** Normalise a track language to the short code used in preferences. */
export function languageKey(value?: string) {
  const v = (value || '').trim().toLowerCase().replace(/_/g, '-');
  const base = v.split('-')[0];
  const known = Object.keys(aliases).find(k => aliases[k].includes(base));
  if (known) return known;
  try { return new Intl.Locale(v).language; } catch { return v; }
}
export function supportedSubtitleLanguage(value?: string) {
  const language = languageKey(value);
  return language === 'en' || language === 'ro' ? language : undefined;
}

export const subtitleLanguages: [Prefs['subtitleLanguage'], string][] = [
  ['ro', 'Romanian'], ['en', 'English'], ['off', 'Off']
];

let current: Prefs = load();
