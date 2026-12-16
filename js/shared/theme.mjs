// FrameCraft studio palette — warm indigo-slate surfaces, crisp high-contrast ink,
// electric indigo primary accent, and warm amber-coral secondary handles.
// Pure data with zero imports so unit tests can load it directly.

export const THEME = Object.freeze({
  brand: "#6c7bff",
  brandHover: "#808eff",
  onBrand: "#ffffff",
  brandSoft: "rgba(108, 123, 255, 0.18)",
  brandSoftHover: "rgba(108, 123, 255, 0.28)",
  brandInk: "#aeb8ff",
  brandGlow: "#c2c9ff",

  warm: "#f5a623",
  warmSoft: "rgba(245, 166, 35, 0.18)",
  warmInk: "#ffd485",

  coral: "#ff7a6b",
  coralSoft: "rgba(255, 122, 107, 0.18)",
  coralInk: "#ffb4ab",

  card: "#171a26",
  surface: "#1e2231",
  fill: "#282d3f",
  fillHover: "#33394f",
  well: "#10121b",
  rule: "#2b3042",
  borderSoft: "rgba(255, 255, 255, 0.06)",
  switchOff: "#596078",

  ink: "#f5f7fc",
  inkSoft: "#dce1ee",
  inkHover: "#ffffff",
  label: "#adb5c9",
  faint: "#8b93a8",

  success: "#34d399",
  successSoft: "rgba(52, 211, 153, 0.16)",
  successInk: "#86efac",

  danger: "#f87171",
  dangerInk: "#fecaca",
  dangerSoft: "#3b1d22",

  warn: "#fbbf24",
  warnInk: "#fde68a",
  warnSoft: "#3a2e14",
});

export const FONT_UI = `Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`;
export const FONT_MONO = `"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;

export const CONTROL_HEIGHT = 27;
export const RADIUS_XS = 5;
export const RADIUS_CONTROL = 7;
export const RADIUS_CARD = 11;

export const SELECT_CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1.5 1.25L5 4.75l3.5-3.5' fill='none' stroke='%23adb5c9' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`;
