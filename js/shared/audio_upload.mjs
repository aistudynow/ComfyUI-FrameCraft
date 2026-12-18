export const AUDIO_COMPANION = "FRAMECRAFT_AUDIO_UI";

// Use the host player, but don't turn a UI-only field into a new wire port.
export function createAudioCompanion(node, name, data, app) {
  const result = app.widgets.AUDIO_UI(node, name, ["AUDIO_UI", data[1]], app);
  const widget = result.widget ?? result;
  widget.options ??= {};
  widget.options.socketless = true;
  widget.options.serialize = false;
  widget.serialize = false;
  return result;
}

// ComfyUI's AUDIOUPLOAD constructor looks up audioUI immediately. The host
// adds the player automatically only for its own audio node classes.
export function prepareAudioUpload(required, widgets) {
  if (required?.audio?.[1]?.audio_upload !== true ||
      typeof widgets?.AUDIO_UI !== "function" || typeof widgets?.AUDIOUPLOAD !== "function") return;
  const upload = required.upload;
  if (upload && upload[0] !== "AUDIOUPLOAD") return;
  required.audioUI ??= [AUDIO_COMPANION, {}];
  // The host hook may already have run. Keep its exact upload definition.
  if (upload) {
    delete required.upload;
    required.upload = upload;
  }
}
