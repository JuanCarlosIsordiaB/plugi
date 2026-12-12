import { localeFor, type Language } from "./messages";

const dateTimeOptions: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const dateTime = {
  en: new Intl.DateTimeFormat(localeFor("en"), dateTimeOptions),
  es: new Intl.DateTimeFormat(localeFor("es"), dateTimeOptions),
};

export function dateTimeLabel(raw: string, language: Language): string {
  const time = Date.parse(raw);
  return Number.isFinite(time) ? dateTime[language].format(time) : raw;
}
