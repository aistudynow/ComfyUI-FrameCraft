// Render-time translation helper. Avoids global MutationObserver DOM scanning.

const DICTIONARIES = {};

export function registerLocaleStrings(lang, table) {
  DICTIONARIES[String(lang).toLowerCase()] = { ...(DICTIONARIES[String(lang).toLowerCase()] ?? {}), ...table };
}

export function activeLocale() {
  try {
    const val = globalThis.app?.ui?.settings?.getSettingValue?.("Comfy.Locale");
    return typeof val === "string" ? val.trim().toLowerCase() : "";
  } catch {
    return "";
  }
}

export function t(text, fallback = text) {
  const locale = activeLocale();
  if (!locale || locale.startsWith("en")) return fallback;
  const exact = DICTIONARIES[locale]?.[text];
  if (exact) return exact;
  const base = locale.split(/[-_]/)[0];
  return DICTIONARIES[base]?.[text] ?? fallback;
}
