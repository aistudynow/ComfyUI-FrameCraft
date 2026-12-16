// Pure math, presets, compatibility rules, and particle simulation for FrameCraft Canvas FX.
// Zero ComfyUI or DOM imports so Node unit tests can exercise every path directly.

export const FX_THEMES = Object.freeze({
  "FrameCraft Indigo": Object.freeze({
    primary: "#6c7bff",
    secondary: "#aeb8ff",
    accent: "#34d399",
    spark: "#c2c9ff",
    runA: "#5865f2",
    runB: "#7c5cff",
    runGlow: "rgba(108, 123, 255, 0.55)",
    runText: "#ffffff",
  }),
  "Pixaroma Ember": Object.freeze({
    primary: "#f59e0b",
    secondary: "#ffd485",
    accent: "#34d399",
    spark: "#fb923c",
    runA: "#ea580c",
    runB: "#f59e0b",
    runGlow: "rgba(245, 158, 11, 0.58)",
    runText: "#ffffff",
  }),
  "Aurora Pulse": Object.freeze({
    primary: "#22d3ee",
    secondary: "#a5b4fc",
    accent: "#34d399",
    spark: "#67e8f9",
    runA: "#0891b2",
    runB: "#6366f1",
    runGlow: "rgba(34, 211, 238, 0.55)",
    runText: "#ffffff",
  }),
  "Minimal Glow": Object.freeze({
    primary: "#94a3b8",
    secondary: "#e2e8f0",
    accent: "#34d399",
    spark: "#cbd5e1",
    runA: "#334155",
    runB: "#475569",
    runGlow: "rgba(148, 163, 184, 0.4)",
    runText: "#f8fafc",
  }),
});

export const FX_THEME_NAMES = Object.freeze(Object.keys(FX_THEMES));
export const DEFAULT_FX_THEME = "FrameCraft Indigo";

export function resolveFxTheme(name) {
  return FX_THEMES[name] ?? FX_THEMES[DEFAULT_FX_THEME];
}

function splitTypes(raw) {
  if (raw == null || raw === "" || raw === "*" || raw === -1) return null;
  if (typeof raw !== "string") return [String(raw)];
  const parts = raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  return parts.includes("*") || !parts.length ? null : parts;
}

export function isSlotTypeCompatible(typeA, typeB) {
  const a = splitTypes(typeA);
  const b = splitTypes(typeB);
  if (!a || !b) return true;
  const setB = new Set(b);
  return a.some((t) => setB.has(t));
}

export function resolveSlotColor(slotType, colorMap, fallback = "#6c7bff") {
  if (slotType != null && colorMap && typeof colorMap === "object") {
    const direct = colorMap[slotType];
    if (typeof direct === "string" && direct.trim()) return direct;
    const upper = String(slotType).split(",")[0]?.trim().toUpperCase();
    if (upper && typeof colorMap[upper] === "string" && colorMap[upper].trim()) {
      return colorMap[upper];
    }
  }
  return fallback;
}

export function createSparkBurst(x, y, color = "#6c7bff", count = 12) {
  const particles = [
    {
      kind: "ring",
      x,
      y,
      radius: 4,
      maxRadius: 24,
      color,
      age: 0,
      duration: 380,
    },
  ];
  const n = Math.max(4, Math.min(24, Number(count) || 12));
  for (let i = 0; i < n; i += 1) {
    const angle = (Math.PI * 2 * i) / n + (i % 2 === 0 ? 0.14 : -0.14);
    const speed = 38 + (i % 3) * 18;
    particles.push({
      kind: "dot",
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: i % 2 === 0 ? 2.8 : 2.0,
      color,
      age: 0,
      duration: 420 + (i % 3) * 60,
    });
  }
  return particles;
}

export function stepSparkParticles(particles, dtMs) {
  const dt = Math.max(0, Math.min(80, Number(dtMs) || 0));
  if (!Array.isArray(particles) || !particles.length || dt <= 0) {
    return Array.isArray(particles) ? particles : [];
  }
  const sec = dt / 1000;
  const drag = Math.pow(0.06, sec);
  const next = [];
  for (const p of particles) {
    const age = p.age + dt;
    if (age >= p.duration) continue;
    const t = age / p.duration;
    if (p.kind === "ring") {
      next.push({
        ...p,
        age,
        radius: 4 + (p.maxRadius - 4) * (1 - Math.pow(1 - t, 3)),
      });
    } else {
      next.push({
        ...p,
        age,
        x: p.x + p.vx * sec,
        y: p.y + p.vy * sec,
        vx: p.vx * drag,
        vy: p.vy * drag,
      });
    }
  }
  return next;
}

export function computeSnapGuides(dragRect, targetRects, reachPx = 8) {
  if (!dragRect || !Array.isArray(targetRects) || !targetRects.length) {
    return { dx: 0, dy: 0, guides: [] };
  }
  const reach = Math.max(1, Number(reachPx) || 8);
  const dx0 = dragRect.x;
  const dxc = dragRect.x + dragRect.w * 0.5;
  const dx1 = dragRect.x + dragRect.w;
  const dy0 = dragRect.y;
  const dyc = dragRect.y + dragRect.h * 0.5;
  const dy1 = dragRect.y + dragRect.h;

  let bestXDist = reach + 0.001;
  let bestX = null;
  let bestYDist = reach + 0.001;
  let bestY = null;

  for (const t of targetRects) {
    if (!t) continue;
    const tx0 = t.x;
    const txc = t.x + t.w * 0.5;
    const tx1 = t.x + t.w;
    const xPairs = [
      [dx0, tx0, "edge"],
      [dx1, tx1, "edge"],
      [dx0, tx1, "edge"],
      [dx1, tx0, "edge"],
      [dxc, txc, "center"],
    ];
    for (const [src, dst, kind] of xPairs) {
      const dist = Math.abs(dst - src);
      if (dist < bestXDist) {
        bestXDist = dist;
        bestX = {
          delta: dst - src,
          at: dst,
          kind,
          from: Math.min(dy0, t.y) - 18,
          to: Math.max(dy1, t.y + t.h) + 18,
        };
      }
    }

    const ty0 = t.y;
    const tyc = t.y + t.h * 0.5;
    const ty1 = t.y + t.h;
    const yPairs = [
      [dy0, ty0, "edge"],
      [dy1, ty1, "edge"],
      [dy0, ty1, "edge"],
      [dy1, ty0, "edge"],
      [dyc, tyc, "center"],
    ];
    for (const [src, dst, kind] of yPairs) {
      const dist = Math.abs(dst - src);
      if (dist < bestYDist) {
        bestYDist = dist;
        bestY = {
          delta: dst - src,
          at: dst,
          kind,
          from: Math.min(dx0, t.x) - 18,
          to: Math.max(dx1, t.x + t.w) + 18,
        };
      }
    }
  }

  const guides = [];
  if (bestX) guides.push({ axis: "x", at: bestX.at, from: bestX.from, to: bestX.to, kind: bestX.kind });
  if (bestY) guides.push({ axis: "y", at: bestY.at, from: bestY.from, to: bestY.to, kind: bestY.kind });

  return {
    dx: bestX ? bestX.delta : 0,
    dy: bestY ? bestY.delta : 0,
    guides,
  };
}
