import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from 'react';
import { ApiError } from '../charging/api';
import { spanish } from './messages';
import { readLanguage, writeLanguage } from './preference';

export type Language = 'en' | 'es';
export type Message = keyof typeof spanish;
type Variables = Record<string, string | number>;
export type Translate = (message: Message, variables?: Variables) => string;

export const languageOptions = [
  { value: 'es', locale: 'es-MX', name: 'Español' },
  { value: 'en', locale: 'en-US', name: 'English' },
] as const;

function translator(language: Language): Translate {
  return (message, variables) => {
    const text = language === 'es' ? spanish[message] : message;
    return variables ? text.replace(/\{(\w+)\}/g, (match, key: string) => String(variables[key] ?? match)) : text;
  };
}

function changeLanguage(language: Language) {
  try { writeLanguage(language); } catch { /* The current language still works without storage. */ }
  if (language === currentLanguage) return;
  currentLanguage = language;
  listeners.forEach(listener => listener());
}

function initializeLanguage() {
  try {
    const stored = readLanguage();
    if (stored === 'es' || stored === 'en') return stored;
  } catch { /* Storage may be unavailable in the browser. */ }
  return 'es';
}

const listeners = new Set<() => void>();
let currentLanguage: Language = initializeLanguage();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

function languageValue(language: Language) {
  return {
    language,
    locale: language === 'es' ? 'es-MX' : 'en-US',
    changeLanguage,
    t: translator(language),
  };
}

const values = { en: languageValue('en'), es: languageValue('es') };
const LanguageContext = createContext(values.es);
const getSnapshot = () => currentLanguage;
const getServerSnapshot = (): Language => 'es';

export function LanguageProvider({ children }: { children: ReactNode }) {
  const language = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const value = values[language];
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = value.locale;
  }, [value.locale]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

/** An error whose message is a translatable key, shown through errorMessage. */
export function localizedError(message: Message) {
  return new Error(message);
}

export function errorMessage(t: Translate, error: unknown) {
  const status = error instanceof ApiError ? error.status : undefined;
  const message = error instanceof Error ? error.message : '';
  if (message && t === values.en.t) {
    return status === 429 ? message + ' ' + t('Please wait before retrying.') : message;
  }
  const known = Object.hasOwn(spanish, message) ? t(message as Message) : undefined;
  if (known) return known;
  if (status === 429) return t('Too many requests. Please wait before retrying.');
  if (status === 400) return t('Check the information you entered and try again.');
  if (status === 401) return t('Sign in again to continue.');
  if (status === 403) return t('You do not have permission to do that.');
  if (status === 404) return t('This information is no longer available.');
  if (status === 409) return t('This action could not be completed because the information has changed.');
  return t('Something went wrong. Please try again.');
}
