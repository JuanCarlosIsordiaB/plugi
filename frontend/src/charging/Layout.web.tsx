import { Slot } from 'expo-router';
import { LanguageProvider } from '../i18n/language';
import './styles.css';

export default function WebLayout() {
  return <LanguageProvider><Slot /></LanguageProvider>;
}
