// Pure Markdown, lighting-tone, Callout, LinkTile, and Director Script
// tokenization helpers for FrameCraft note/text panels. Zero DOM or
// ComfyUI imports so node:test exercises every decision cleanly.

const TEXT_LIMIT = 24000;
const URL_MAX = 2000;
const ROW_LIMIT = 60;

export const NOTE_TONES = ["glow", "indigo", "teal", "amber", "green", "red"];

function str(value, limit = 400) {
  if (value === undefined || value === null) return "";
  return String(value).slice(0, limit);
}

export function safeNoteUrl(value) {
  const text = str(value, URL_MAX).trim();
  if (!/^https?:\/\/[^\s<>"]+$/i.test(text)) return "";
  return text;
}

export function urlHostLabel(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
    const label = parsed.hostname.replace(/^www\./, "") + path;
    return label.length > 60 ? `${label.slice(0, 57)}...` : label;
  } catch {
    return "";
  }
}

function emptyJsonNote() {
  return {
    isJson: true,
    v: 1,
    title: "",
    subtitle: "",
    author: "",
    body: "",
    models: [],
    packs: [],
    links: [],
    layout: "card",
    accent: "",
  };
}

function normalizeModelRow(row) {
  if (!row || typeof row !== "object") return null;
  const name = str(row.name).trim();
  if (!name) return null;
  return {
    name,
    dir: str(row.dir, 120).trim().replace(/^[\\/]+|[\\/]+$/g, ""),
    url: safeNoteUrl(row.url),
    size: str(row.size, 40).trim(),
    note: str(row.note, 300).trim(),
  };
}

function normalizePackRow(row) {
  if (!row || typeof row !== "object") return null;
  const name = str(row.name).trim();
  if (!name) return null;
  return { name, url: safeNoteUrl(row.url), node: str(row.node, 200).trim() };
}

function normalizeLinkRow(row) {
  if (!row || typeof row !== "object") return null;
  const url = safeNoteUrl(row.url);
  const label = str(row.label, 80).trim();
  if (!url && !label) return null;
  return { label: label || urlHostLabel(url) || url, url };
}

function normalizeRows(list, fn) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const row of list.slice(0, ROW_LIMIT)) {
    const clean = fn(row);
    if (clean) out.push(clean);
  }
  return out;
}

// Accepts either a plain Markdown string or an AusBoss/FrameCraft JSON guide.
export function parseNoteDocument(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const doc = emptyJsonNote();
    doc.title = str(raw.title, 200).trim();
    doc.subtitle = str(raw.subtitle, 400).trim();
    doc.author = str(raw.author, 120).trim();
    doc.body = str(raw.body, TEXT_LIMIT);
    doc.models = normalizeRows(raw.models, normalizeModelRow);
    doc.packs = normalizeRows(raw.packs, normalizePackRow);
    doc.links = normalizeRows(raw.links, normalizeLinkRow);
    doc.layout = ["card", "banner", "tile"].includes(raw.layout) ? raw.layout : "card";
    const accent = str(raw.accent, 20).trim();
    doc.accent = /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : "";
    return doc;
  }
  const text = str(raw, TEXT_LIMIT);
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parseNoteDocument(parsed);
      }
    } catch {
      // Malformed JSON falls back to plain Markdown display rather than losing text.
    }
  }
  return {
    isJson: false,
    v: 0,
    title: "",
    subtitle: "",
    author: "",
    body: text,
    models: [],
    packs: [],
    links: [],
    layout: "card",
    accent: "",
  };
}

export function serializeNoteDocument(doc, nextBody, nextTitle) {
  if (!doc?.isJson) return str(nextBody, TEXT_LIMIT);
  const out = {
    v: 1,
    title: nextTitle !== undefined ? str(nextTitle, 200).trim() : doc.title,
    subtitle: doc.subtitle,
    author: doc.author,
    body: str(nextBody, TEXT_LIMIT),
    models: doc.models,
    packs: doc.packs,
    links: doc.links,
    layout: doc.layout,
    accent: doc.accent,
  };
  return JSON.stringify(out);
}

// ---------------------------------------------------------------------------
// Markdown + lighting-tone parser (strictly outputs data, never HTML strings).
// ---------------------------------------------------------------------------

const INLINE_RE = /(?:\[(glow|indigo|teal|amber|green|red)\]([^\n]+?)\[\/\1\]|\*\*([^\n]+?)\*\*|`([^`\n]+?)`|\[([^\]\n]+?)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)|(https?:\/\/[^\s<>"]+)|(?<![\w*])\*([^*\n]+?)\*(?![\w*]))/;

export function parseNoteInline(text, depth = 0) {
  const spans = [];
  let rest = str(text, TEXT_LIMIT);
  while (rest.length) {
    const m = INLINE_RE.exec(rest);
    if (!m) {
      spans.push({ type: "text", text: rest });
      break;
    }
    if (m.index > 0) spans.push({ type: "text", text: rest.slice(0, m.index) });
    const full = m[0];
    if (m[1]) {
      const inner = depth < 2 ? parseNoteInline(m[2], depth + 1) : [{ type: "text", text: m[2] }];
      spans.push({ type: "tone", tone: m[1], spans: inner, text: m[2] });
    } else if (m[3] !== undefined) {
      const inner = depth < 2 ? parseNoteInline(m[3], depth + 1) : [{ type: "text", text: m[3] }];
      spans.push({ type: "strong", spans: inner, text: m[3] });
    } else if (m[4] !== undefined) {
      spans.push({ type: "code", text: m[4] });
    } else if (m[5] !== undefined) {
      const url = safeNoteUrl(m[6]);
      spans.push(url ? { type: "link", text: m[5], url } : { type: "text", text: full });
    } else if (m[7] !== undefined) {
      let clean = m[7];
      let trail = "";
      while (clean.length && /[.,;:!?)]/.test(clean[clean.length - 1])) {
        const tail = clean[clean.length - 1];
        if (tail === ")" && (clean.match(/\(/g)?.length ?? 0) >= (clean.match(/\)/g)?.length ?? 0)) break;
        trail = tail + trail;
        clean = clean.slice(0, -1);
      }
      const url = safeNoteUrl(clean);
      if (url) {
        spans.push({ type: "link", text: urlHostLabel(url) || url, url });
        if (trail) spans.push({ type: "text", text: trail });
      } else {
        spans.push({ type: "text", text: full });
      }
    } else if (m[8] !== undefined) {
      spans.push({ type: "em", text: m[8] });
    } else {
      spans.push({ type: "text", text: full });
    }
    rest = rest.slice(m.index + full.length);
  }
  return spans;
}

function tableCells(line) {
  let row = line.trim();
  if (!row.includes("|")) return [];
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

export function parseNoteMarkdown(text) {
  const lines = str(text, TEXT_LIMIT).replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let paragraph = [];
  let list = null;
  let quote = null;
  let code = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const spans = [];
    paragraph.forEach((line, idx) => {
      if (idx) spans.push({ type: "br" });
      spans.push(...parseNoteInline(line));
    });
    blocks.push({ type: "paragraph", spans });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  const flushQuote = () => {
    if (!quote) return;
    const spans = [];
    quote.forEach((line, idx) => {
      if (idx) spans.push({ type: "br" });
      spans.push(...parseNoteInline(line));
    });
    blocks.push({ type: "blockquote", spans });
    quote = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trimEnd();
    if (code) {
      if (/^```/.test(line.trim())) {
        blocks.push(code);
        code = null;
      } else {
        code.text += (code.text ? "\n" : "") + rawLine;
      }
      continue;
    }
    const fence = /^```([^\s`]*)/.exec(line.trim());
    if (fence) {
      flushParagraph();
      flushList();
      flushQuote();
      code = { type: "code", lang: fence[1] || "", text: "" };
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      flushQuote();
      continue;
    }
    if (line.includes("|") && lines[i + 1]?.includes("|")) {
      const divider = tableCells(lines[i + 1]);
      const headers = tableCells(line);
      if (headers.length && headers.length === divider.length && divider.every((c) => /^:?-{3,}:?$/.test(c))) {
        flushParagraph();
        flushList();
        flushQuote();
        const align = divider.map((c) => (c.endsWith(":") ? (c.startsWith(":") ? "center" : "right") : "left"));
        const rows = [];
        i++;
        while (lines[i + 1]?.includes("|")) {
          const cells = tableCells(lines[i + 1]);
          if (cells.length !== headers.length) break;
          rows.push(cells.map((c) => parseNoteInline(c)));
          i++;
        }
        blocks.push({ type: "table", headers: headers.map((h) => parseNoteInline(h)), align, rows });
        continue;
      }
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      flushQuote();
      blocks.push({ type: "heading", level: heading[1].length, spans: parseNoteInline(heading[2]) });
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph();
      flushList();
      flushQuote();
      blocks.push({ type: "hr" });
      continue;
    }
    const qm = /^\s*>\s?(.*)$/.exec(line);
    if (qm) {
      flushParagraph();
      flushList();
      if (!quote) quote = [];
      quote.push(qm[1]);
      continue;
    }
    flushQuote();

    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      const start = ordered ? Math.max(1, Number(numbered[1]) || 1) : 1;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { type: "list", ordered, start, items: [] };
      }
      list.items.push(parseNoteInline(ordered ? numbered[2] : bullet[1]));
      continue;
    }
    if (list) {
      if (/^\s{2,}/.test(rawLine)) {
        list.items[list.items.length - 1].push({ type: "br" }, ...parseNoteInline(line.trim()));
        continue;
      }
      flushList();
    }
    paragraph.push(line);
  }
  if (code) blocks.push(code);
  flushParagraph();
  flushList();
  flushQuote();
  return blocks;
}

export function wrapNoteSelection(text, start = 0, end = start, before = "", after = before, fallback = "text") {
  const value = String(text ?? "");
  const low = Math.max(0, Math.min(start, end));
  const high = Math.min(value.length, Math.max(start, end));
  const selected = value.slice(low, high);
  const middle = selected || fallback;
  const insert = `${before}${middle}${after}`;
  const selStart = selected ? low + insert.length : low + before.length;
  const selEnd = selected ? selStart : selStart + middle.length;
  return { from: low, to: high, insert, selectionStart: selStart, selectionEnd: selEnd };
}

export function toggleLinePrefix(text, start = 0, end = start, prefix = "## ") {
  const value = String(text ?? "");
  const low = Math.max(0, Math.min(start, end));
  const high = Math.min(value.length, Math.max(start, end));
  const from = low === 0 ? 0 : value.lastIndexOf("\n", low - 1) + 1;
  const stop = value.indexOf("\n", high);
  const to = stop < 0 ? value.length : stop;
  const lines = value.slice(from, to).split("\n");
  const allHave = lines.every((l) => !l.trim() || l.startsWith(prefix));
  const insert = lines
    .map((l) => {
      if (!l.trim() && lines.length > 1) return l;
      return allHave ? (l.startsWith(prefix) ? l.slice(prefix.length) : l) : `${prefix}${l}`;
    })
    .join("\n");
  return low === high
    ? { from, to, insert, selectionStart: from + insert.length, selectionEnd: from + insert.length }
    : { from, to, insert, selectionStart: from, selectionEnd: from + insert.length };
}

// ---------------------------------------------------------------------------
// Callout & LinkTile parsing, arrow links, auto-sizing, and Info Card rows.
// ---------------------------------------------------------------------------

export const CALLOUT_FONT_MIN = 12;
export const CALLOUT_FONT_MAX = 30;
export const CALLOUT_SMALL_MARK = "###### ";

const VS16 = "\uFE0F";
const ARROW_KIND_OF = new Map([
  ["\u2B06", "up"], ["\u2B07", "down"], ["\u2B05", "left"], ["\u27A1", "right"],
  ["\u2197", "upright"], ["\u2198", "downright"], ["\u2199", "downleft"], ["\u2196", "upleft"],
  ["\u2195", "updown"], ["\u2194", "leftright"],
  ["\u2191", "up"], ["\u2193", "down"], ["\u2190", "left"], ["\u2192", "right"],
  ["\u{1F446}", "up"], ["\u{1F447}", "down"], ["\u{1F448}", "left"], ["\u{1F449}", "right"],
  ["->", "right"], ["<-", "left"],
]);

const TARGET_ID = "[A-Za-z0-9_]+(?::[A-Za-z0-9_]+)*";
const WORDS_LINK_RE = /\[([^\[\]\n]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/g;
const ARROW_RE = new RegExp(`(${[...ARROW_KIND_OF.keys()].join("|")})${VS16}?(?:#(${TARGET_ID}))?`, "gu");
const HEADING_STRIP_RE = /^\s*#{1,6}\s+/;
const SMALL_LINE_RE = /^\s*#{6}\s+(?=\S)/;
const STYLE_RUN_RE = /(?:\[(glow|indigo|teal|amber|green|red)\]([^\n]+?)\[\/\1\]|\*\*([^\n]+?)\*\*|`([^`\n]+?)`)/g;

export const CALLOUT_ARROW_ANGLE = {
  right: 0, downright: 45, down: 90, downleft: 135, left: 180, upleft: 225, up: 270, upright: 315,
  leftright: 0, updown: 90,
};
export const CALLOUT_DOUBLE_ARROWS = new Set(["leftright", "updown"]);
export const CALLOUT_ARROW_CHOICES = [
  ["up", "\u2B06\uFE0F"], ["down", "\u2B07\uFE0F"], ["left", "\u2B05\uFE0F"], ["right", "\u27A1\uFE0F"],
  ["upleft", "\u2196\uFE0F"], ["upright", "\u2197\uFE0F"], ["downleft", "\u2199\uFE0F"], ["downright", "\u2198\uFE0F"],
];

export function calloutLinkTarget(raw) {
  const text = String(raw ?? "").trim();
  const safe = safeNoteUrl(text);
  if (safe) return { url: safe };
  const id = text.startsWith("#") ? text.slice(1) : null;
  if (id === null) return null;
  if (/^g\d+$/.test(id)) return { group: id.slice(1) };
  return new RegExp(`^${TARGET_ID}$`).test(id) ? { link: id } : null;
}

export function tileLinkFields(text) {
  const value = String(text ?? "").trim();
  const match = /^\[([^\[\]\n]+)\]\((.+)\)$/.exec(value);
  if (!match || !calloutLinkTarget(match[2])?.url) return null;
  const blocks = parseCalloutBlocks(value);
  if (blocks.length !== 1 || blocks[0].length !== 1 || blocks[0][0].some((p) => p.url !== match[2])) return null;
  return { label: match[1], url: match[2] };
}

export function tileLinkText(label, url) {
  const text = `[${String(label ?? "").trim()}](${String(url ?? "").trim()})`;
  if (!tileLinkFields(text)) {
    throw new Error("Enter a label without brackets and an http:// or https:// URL.");
  }
  return text;
}

function calloutArrows(text, extra = {}) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(ARROW_RE)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), ...extra });
    const piece = { arrow: ARROW_KIND_OF.get(m[1]), ...extra };
    if (m[2] !== undefined) Object.assign(piece, calloutLinkTarget(`#${m[2]}`) ?? { link: m[2] });
    out.push(piece);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), ...extra });
  return out;
}

function calloutStyled(line) {
  const out = [];
  let last = 0;
  for (const m of line.matchAll(STYLE_RUN_RE)) {
    if (m.index > last) out.push(...calloutArrows(line.slice(last, m.index)));
    if (m[1]) out.push(...calloutArrows(m[2], { tone: m[1] }));
    else if (m[3] !== undefined) out.push(...calloutArrows(m[3], { bold: true }));
    else if (m[4] !== undefined) out.push({ text: m[4], code: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(...calloutArrows(line.slice(last)));
  return out;
}

function calloutPieces(source) {
  const normalized = source.replace(
    /\*\*(\[[^\[\]\n]+\])(\([^\s()]+(?:\([^\s()]*\)[^\s()]*)*\))\*\*/g,
    (_all, words, target) => `[**${words.slice(1, -1)}**]${target}`,
  );
  const out = [];
  let last = 0;
  let run = 0;
  for (const m of normalized.matchAll(WORDS_LINK_RE)) {
    const target = calloutLinkTarget(m[2]);
    if (!target) continue;
    if (m.index > last) out.push(...calloutStyled(normalized.slice(last, m.index)));
    run += 1;
    for (const piece of calloutStyled(m[1])) {
      out.push(piece.link !== undefined || piece.group !== undefined ? piece : { ...piece, ...target, run });
    }
    last = m.index + m[0].length;
  }
  if (last < normalized.length) out.push(...calloutStyled(normalized.slice(last)));
  return out;
}

export function parseCalloutBlocks(text) {
  const blocks = [];
  let lines = [];
  const flush = () => {
    if (lines.length) blocks.push(lines);
    lines = [];
  };
  for (const raw of str(text, TEXT_LIMIT).replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(HEADING_STRIP_RE, "").trim();
    if (!line) {
      flush();
      continue;
    }
    const parts = calloutPieces(line);
    if (SMALL_LINE_RE.test(raw)) parts.small = true;
    lines.push(parts);
  }
  flush();
  return blocks;
}

function cellSplit(line) {
  const masked = line.replace(WORDS_LINK_RE, (all) => " ".repeat(all.length));
  return masked.indexOf("|");
}

export function calloutCardCells(line) {
  const bare = String(line ?? "").trim().replace(/^\|/, "").replace(/\|$/, "");
  const at = cellSplit(bare);
  if (at < 0) return null;
  let label = bare.slice(0, at).trim();
  let value = bare.slice(at + 1).trim();
  if (!label || !value) return null;
  if (label.startsWith("**") && !label.slice(2).includes("**") && value.endsWith("**") && !value.slice(0, -2).includes("**")) {
    label = `${label}**`;
    value = `**${value}`;
  }
  return [label, value];
}

export function isCalloutCardText(text) {
  return str(text, TEXT_LIMIT)
    .split(/\r?\n/)
    .some((raw) => Boolean(calloutCardCells(raw.replace(HEADING_STRIP_RE, "").trim())));
}

export function parseCalloutCard(text) {
  const blocks = [];
  let lines = [];
  let first = true;
  const flush = () => {
    if (lines.length) blocks.push(lines);
    lines = [];
  };
  for (const raw of str(text, TEXT_LIMIT).replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(HEADING_STRIP_RE, "").trim();
    if (!line) {
      flush();
      continue;
    }
    if (/^\|?[\s:|-]*-[\s:|-]*\|?$/.test(line) && line.includes("|")) continue;
    const small = SMALL_LINE_RE.test(raw);
    const cells = calloutCardCells(line);
    let item;
    if (first && !small && !cells) {
      item = { kind: "title", pieces: calloutPieces(line) };
    } else if (cells) {
      const sides = cells.map((cell) => calloutPieces(cell));
      const shown = sides.flat().filter((p) => p.arrow || p.text?.trim());
      item = { kind: "row", cells: sides, highlight: shown.length > 0 && shown.every((p) => p.bold || p.tone) };
    } else {
      item = { kind: "text", pieces: calloutPieces(line) };
    }
    first = false;
    if (small) item.small = true;
    lines.push(item);
  }
  flush();
  return blocks;
}

export function fitCalloutFontSize(fits, min = CALLOUT_FONT_MIN, max = CALLOUT_FONT_MAX) {
  let low = min;
  let high = max;
  if (fits(high)) return high;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
}

export function calloutArrowText(emoji, nodeId) {
  return nodeId === undefined || nodeId === null || nodeId === "" ? emoji : `${emoji}#${nodeId}`;
}

export function calloutToggleSmall(text, start = 0, end = start) {
  const value = String(text ?? "");
  const low = Math.max(0, Math.min(start, end));
  const high = Math.min(value.length, Math.max(start, end));
  const from = low === 0 ? 0 : value.lastIndexOf("\n", low - 1) + 1;
  const stop = value.indexOf("\n", high);
  const to = stop < 0 ? value.length : stop;
  const lines = value.slice(from, to).split("\n");
  const written = lines.filter((line) => line.trim());
  const allSmall = written.length > 0 && written.every((line) => SMALL_LINE_RE.test(line));
  const insert = lines
    .map((line) => {
      if (!line.trim()) return line;
      const bare = line.replace(HEADING_STRIP_RE, "");
      return allSmall ? bare : CALLOUT_SMALL_MARK + bare;
    })
    .join("\n");
  const grown = insert.length - (to - from);
  const caret = Math.max(from, Math.min(from + insert.length, low + grown));
  return low === high
    ? { from, to, insert, selectionStart: caret, selectionEnd: caret }
    : { from, to, insert, selectionStart: from, selectionEnd: from + insert.length };
}

export function frameTargetBounds(targetRect, viewRect, fillRatio = 0.72) {
  const [x, y, w, h] = targetRect;
  const vw = Math.max(200, Number(viewRect?.[0]) || 1280);
  const vh = Math.max(200, Number(viewRect?.[1]) || 720);
  const scale = Math.min(1, (vw * fillRatio) / Math.max(1, w), (vh * fillRatio) / Math.max(1, h));
  const fw = vw / scale;
  const fh = vh / scale;
  return [x + w / 2 - fw / 2, y + h / 2 - fh / 2, fw, fh];
}

// ---------------------------------------------------------------------------
// Director Prompt script lighting tokenizer (safe DOM data, zero innerHTML).
// ---------------------------------------------------------------------------

const SCRIPT_TOKENS_RE = /(@\d)|("[^"\n]*"?)/g;
const SCRIPT_LABEL_RE = /^\s*(sound|music|camera|look):/i;

function tokenizeScriptLine(line, wired) {
  const tokens = [];
  let rest = line;
  const time = /^(\s*)(\d+(?:\.\d+)?s:)/.exec(rest);
  const key = /^(\s*)(sound|music|camera|look):/i.exec(rest);
  if (time) {
    if (time[1]) tokens.push({ kind: "plain", text: time[1] });
    tokens.push({ kind: "time", text: time[2] });
    rest = rest.slice(time[0].length);
  } else if (key) {
    if (key[1]) tokens.push({ kind: "plain", text: key[1] });
    tokens.push({ kind: "key", text: `${key[2]}:` });
    rest = rest.slice(key[0].length);
  }
  let at = 0;
  for (const m of rest.matchAll(SCRIPT_TOKENS_RE)) {
    if (m.index > at) tokens.push({ kind: "plain", text: rest.slice(at, m.index) });
    if (m[1]) {
      const n = Number(m[1].slice(1));
      const ok = n >= 1 && n <= 4 && wired(n);
      tokens.push({ kind: ok ? "at" : "at-unknown", text: m[1] });
    } else {
      tokens.push({ kind: "say", text: m[2] });
    }
    at = m.index + m[0].length;
  }
  if (at < rest.length) tokens.push({ kind: "plain", text: rest.slice(at) });
  return tokens;
}

export function tokenizeDirectorScript(text, wired = () => true) {
  const source = String(text ?? "");
  const lines = source.split("\n");
  const cuts = !/\bno cuts\b/i.test(source);
  const filled = lines.map((line) => line.trim() !== "");
  const label = lines.map((line) => SCRIPT_LABEL_RE.test(line));
  return lines.map((line, idx) => {
    if (filled[idx]) return { kind: "line", tokens: tokenizeScriptLine(line, wired) };
    const before = filled.slice(0, idx).some(Boolean);
    const next = filled.indexOf(true, idx + 1);
    const after = next >= 0 && !label[next];
    const firstBlank = idx > 0 && filled[idx - 1];
    if (cuts && before && after && firstBlank) return { kind: "cut", text: line };
    return { kind: "blank", text: line };
  });
}
