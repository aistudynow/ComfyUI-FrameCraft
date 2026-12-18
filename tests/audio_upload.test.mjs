import assert from "node:assert/strict";
import test from "node:test";
import { AUDIO_COMPANION, createAudioCompanion, prepareAudioUpload } from "../js/shared/audio_upload.mjs";

const widgets = { AUDIO_UI() {}, AUDIOUPLOAD() {} };
const audio = [["tone.wav"], { audio_upload: true }];
const upload = ["AUDIOUPLOAD", { label: "Upload" }];

test("Load Audio creates the host player before the uploader in either registration order", () => {
  for (const coreFirst of [true, false]) {
    const required = { audio, start_seconds: ["FLOAT"], end_seconds: ["FLOAT"] };
    if (coreFirst) required.upload = upload;
    prepareAudioUpload(required, widgets);
    if (!coreFirst) required.upload = upload;
    const seen = [];
    for (const [name, [type]] of Object.entries(required)) {
      if (type === "AUDIOUPLOAD") assert.ok(seen.includes("audioUI"));
      seen.push(name);
    }
    assert.deepEqual(seen, ["audio", "start_seconds", "end_seconds", "audioUI", "upload"]);
    assert.equal(required.audioUI[0], AUDIO_COMPANION);
    assert.equal(required.upload, upload);
    assert.equal(required.audio, audio);
  }
});

test("the companion delegates to ComfyUI without adding an input or persisted field", () => {
  const node = {};
  const native = { widget: { options: { vueNodeRenderer: "native" } } };
  const host = { widgets: { AUDIO_UI(target, name, data) {
    assert.equal(target, node);
    assert.equal(name, "audioUI");
    assert.equal(data[0], "AUDIO_UI");
    return native;
  } } };
  const result = createAudioCompanion(node, "audioUI", [AUDIO_COMPANION, {}], host);
  assert.equal(result, native);
  assert.equal(result.widget.serialize, false);
  assert.equal(result.widget.options.serialize, false);
  assert.equal(result.widget.options.socketless, true);
  assert.equal(result.widget.options.vueNodeRenderer, "native");
});

test("repeat registration keeps an existing player and the same widget order", () => {
  const player = ["AUDIO_UI", { existing: true }];
  const required = { audio, upload, audioUI: player };
  prepareAudioUpload(required, widgets);
  prepareAudioUpload(required, widgets);
  assert.deepEqual(Object.keys(required), ["audio", "audioUI", "upload"]);
  assert.equal(required.audioUI, player);
});

test("hosts without the matching native widgets keep their existing definitions", () => {
  for (const host of [undefined, {}, { AUDIO_UI() {} }, { AUDIOUPLOAD() {} }]) {
    const required = { audio, upload };
    prepareAudioUpload(required, host);
    assert.deepEqual(required, { audio, upload });
  }
  const noUpload = { audio: [["tone.wav"], {}] };
  prepareAudioUpload(noUpload, widgets);
  assert.deepEqual(Object.keys(noUpload), ["audio"]);
});
