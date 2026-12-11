import { File, Paths } from 'expo-file-system';

export function readLanguage() {
  const file = new File(Paths.document, 'plugi.language');
  return file.exists ? file.textSync() : null;
}

export function writeLanguage(language: string) {
  new File(Paths.document, 'plugi.language').writeSync(language);
}
