// Pure filtering, folder browsing, and virtual scroll logic for media_picker.mjs.

export function parseMediaRef(value, defaultFolder = "input") {
  let raw = String(value ?? "").replace(/\\/g, "/").trim();
  if (!raw) return null;
  let type = defaultFolder;
  const tail = raw.match(/\s+\[(input|output|temp)\]$/i);
  if (tail) {
    type = tail[1].toLowerCase();
    raw = raw.slice(0, tail.index);
  }
  const slash = raw.lastIndexOf("/");
  const subfolder = slash >= 0 ? raw.slice(0, slash) : "";
  const filename = slash >= 0 ? raw.slice(slash + 1) : raw;
  return filename ? { filename, subfolder, type } : null;
}

export function filterMedia(values, query) {
  const list = Array.isArray(values) ? values.map(String) : [];
  const terms = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  return list.filter((value) => {
    const text = value.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

export function mediaLabel(value) {
  const ref = parseMediaRef(value);
  if (!ref) return { folder: "", name: String(value ?? "") };
  const where = ref.type === "input" ? "" : ` [${ref.type}]`;
  return { folder: ref.subfolder ? `${ref.subfolder}/` : "", name: `${ref.filename}${where}` };
}

export function moveHighlight(index, delta, length) {
  if (!(length > 0)) return -1;
  if (index < 0 || index >= length) return delta > 0 ? 0 : length - 1;
  return Math.max(0, Math.min(length - 1, index + delta));
}

export function browseMediaRows(options, query, directory = [], bare = (v) => v) {
  if (String(query ?? "").trim()) {
    return filterMedia(options, query).map((value) => ({ kind: "file", value }));
  }
  const folders = new Map();
  const files = [];
  for (const value of options) {
    const parts = bare(value).replace(/\\/g, "/").split("/").filter(Boolean);
    if (!directory.every((part, i) => parts[i] === part)) continue;
    const name = parts[directory.length];
    if (!name) continue;
    if (parts.length > directory.length + 1) {
      if (!folders.has(name)) folders.set(name, { kind: "folder", label: name, directory: [...directory, name] });
    } else {
      files.push({ kind: "file", value });
    }
  }
  return [
    ...(directory.length ? [{ kind: "back", label: "..", directory: directory.slice(0, -1) }] : []),
    ...folders.values(),
    ...files,
  ];
}

export function mediaFolderOf(value, bare = (v) => v) {
  const parts = bare(String(value ?? "")).replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.slice(0, -1);
}

export function visibleMediaRange(total, scrollTop, height, rowHeight, overscan) {
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(total, Math.ceil((scrollTop + height) / rowHeight) + overscan);
  return { first, last };
}
