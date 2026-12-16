// Verify JS module hygiene: plain relative .mjs imports (so cache_guard tags them),
// zero .connect( calls, and valid appearance/theme exports.

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const JS_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "js");

function walkJs(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.name.endsWith(".js") || entry.name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

test("all FrameCraft JS files avoid dynamic .mjs URLs and index-based .connect()", () => {
  const files = walkJs(JS_ROOT);
  assert.ok(files.length >= 15);
  for (const f of files) {
    const src = readFileSync(f, "utf-8");
    assert.ok(!src.includes(".connect("), `${f}: contains '.connect('`);
    assert.doesNotMatch(src, /new\s+URL\([^)]*\.mjs/, `${f}: dynamic .mjs URL breaks cache-busting`);
  }
});

test("all FrameCraft JS files import any shared/*.mjs symbols they invoke", () => {
  const sharedExports = new Set();
  for (const f of walkJs(join(JS_ROOT, "shared"))) {
    const src = readFileSync(f, "utf-8");
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?\s+|class\s+|const\s+|let\s+|var\s+)([A-Za-z_$][\w$]*)/g)) {
      sharedExports.add(m[1]);
    }
  }
  assert.ok(sharedExports.has("cardHeight"));

  for (const f of walkJs(JS_ROOT)) {
    const src = readFileSync(f, "utf-8");
    const declared = new Set();
    for (const m of src.matchAll(/\b(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
      declared.add(m[1]);
    }
    for (const m of src.matchAll(/import\s+\{([^}]+)\}\s+from/gs)) {
      for (const part of m[1].split(",")) {
        const toks = part.trim().split(/\s+/);
        const name = toks[toks.length - 1];
        if (name) declared.add(name);
      }
    }
    const lines = src.split(/\r?\n/);
    for (const m of src.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*(?=\()/g)) {
      const fn = m[1];
      if (!sharedExports.has(fn) || declared.has(fn)) continue;
      const lineNo = src.slice(0, m.index).split(/\r?\n/).length;
      const line = lines[lineNo - 1] ?? "";
      if (fn === "t" && /\bt\s*\(/.test(line) === false) continue;
      if (new RegExp(`^\\s*(?:async\\s+)?${fn}\\s*\\(`).test(line)) continue;
      assert.fail(`${f}:${lineNo}: calls shared symbol '${fn}()' without importing or declaring it`);
    }
  }
});
