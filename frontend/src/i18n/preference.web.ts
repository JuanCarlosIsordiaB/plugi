export function readLanguage() {
  return window.localStorage.getItem('plugi.language');
}

export function writeLanguage(language: string) {
  window.localStorage.setItem('plugi.language', language);
}
