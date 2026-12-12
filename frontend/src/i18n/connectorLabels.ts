import type { Language } from './language';

const spanishConnectorLabels = new Map([
  ['j1772', 'Tipo 1 (J1772)'],
  ['type_2', 'Tipo 2 (Mennekes)'],
  ['ccs1', 'CCS Combo 1'],
  ['ccs2', 'CCS Combo 2'],
  ['chademo', 'CHAdeMO'],
  ['nacs', 'NACS (J3400)'],
  ['gbt_ac', 'GB/T CA'],
  ['gbt_dc', 'GB/T CC'],
  ['household_outlet', 'Contacto doméstico'],
  ['nema_14_50', 'NEMA 14-50'],
]);

export function connectorLabel(language: Language, id: string, fallback: string) {
  return language === 'es' ? spanishConnectorLabels.get(id) ?? fallback : fallback;
}
