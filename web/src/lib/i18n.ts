import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../locales/en';
import it from '../locales/it';

function initialLanguage(): 'en' | 'it' {
  try {
    const p = JSON.parse(localStorage.getItem('oto-appearance') || '{}');
    if (p.locale === 'it' || p.locale === 'en') return p.locale;
  } catch {
    /* ignore */
  }
  return navigator.language?.toLowerCase().startsWith('it') ? 'it' : 'en';
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, it: { translation: it } },
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

i18n.on('languageChanged', (lng) => document.documentElement.setAttribute('lang', lng));

export default i18n;
