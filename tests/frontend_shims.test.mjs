import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Set FRAMECRAFT_FRONTEND_STATIC to the installed frontend's static directory.
// Run in a fresh module context so the application and API shims are unmodified.
test("Seed registers through the installed ComfyUI app and API shims", {
  skip: !process.env.FRAMECRAFT_FRONTEND_STATIC && "No frontend static directory selected",
}, () => {
  const result = execFileSync(process.execPath, ["--experimental-vm-modules", "--no-warnings",
    "--input-type=module", "-e", `
      import vm from "node:vm";
      import fs from "node:fs";
      import path from "node:path";
      const names = [];
      const app = { registerExtension: e => names.push(e.name) };
      const context = vm.createContext({ window: { comfyAPI:{ app:{app}, api:{api:{}} } } });
      const cache = new Map();
      function load(file) {
        if (!cache.has(file)) cache.set(file, new vm.SourceTextModule(fs.readFileSync(file,"utf8"),
          { identifier:file, context }));
        return cache.get(file);
      }
      const entry = load(path.resolve("js/seed/index.js"));
      await entry.link((spec, parent) => load(spec.startsWith("../../../scripts/")
        ? path.resolve(process.env.FRAMECRAFT_FRONTEND_STATIC,"scripts",path.basename(spec))
        : path.resolve(path.dirname(parent.identifier), spec)));
      await entry.evaluate();
      console.log(names.join(","));
    `], { cwd:fileURLToPath(new URL("../", import.meta.url)), encoding:"utf8" });
  assert.equal(result.trim(), "FrameCraft.Seed");
});
