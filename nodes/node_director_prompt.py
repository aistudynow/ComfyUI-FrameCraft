"""Director Script Prompt ◈ — multi-subject timed script & audio-beat prompt builder."""

from __future__ import annotations

import inspect
import sys

from ._director_helpers import (
    CAMERAS,
    CAST_JOBS,
    H3_FPS,
    KEEP_TAIL_FRAMES,
    LOOKS,
    SONG_UNDER_RMS,
    VIDEO_JOBS,
    VOICE_MAX_SEC,
    compile_director_prompt,
    detect_audio_beats,
    join_six_sections,
    snap_h3_frames,
)

UI_KEY = "fc_director_prompt"


def _cut_audio_segment(audio, start_s: float, dur_s: float, name: str):
    rate = int(audio["sample_rate"])
    wf = audio["waveform"]
    first = int(round(start_s * rate))
    if first >= wf.shape[-1]:
        raise ValueError(f"Director Script Prompt: {name} start ({start_s}s) passes end of audio.")
    end = first + int(round(dur_s * rate))
    return {"waveform": wf[..., first:end], "sample_rate": rate}


def _level_song_under(song):
    wf = song["waveform"]
    rms = float(wf.pow(2).mean().sqrt())
    if rms <= 1e-6:
        return song
    gain = min(1.0, SONG_UNDER_RMS / rms)
    return {"waveform": wf * gain, "sample_rate": song["sample_rate"]}


def _try_tidy_with_clip(script: str, clip) -> str:
    if clip is None or not str(script or "").strip():
        return script
    nodes_map = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", None)
    gen = nodes_map.get("TextGenerate") if isinstance(nodes_map, dict) else None
    if gen is None or not hasattr(gen, "execute"):
        return script
    try:
        kwargs = {"clip": clip, "prompt": script, "max_length": 1024, "sampling_mode": {"sampling_mode": "off"}}
        if "system_prompt" in inspect.signature(gen.execute).parameters:
            kwargs["system_prompt"] = "Clean typos and split run-on actions into concise timed lines while keeping quoted speech verbatim."
        res = gen.execute(**kwargs)
        return str(res.result[0] or script)
    except Exception:
        return script


class FrameCraftDirectorPrompt:
    CATEGORY = "◈ FrameCraft/Prompt"
    DESCRIPTION = (
        "Interactive storyboard script builder for video models (MiniMax H3 & multi-ref pipelines): "
        "combines timed scene lines, @1..@4 subject bindings, dialogue, voice/music timing, and audio beat snapping."
    )
    SEARCH_ALIASES = ["director prompt", "h3 prompt writer", "minimax prompt", "scene script", "cut on beat", "framecraft"]
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "script": ("STRING", {"default": "", "multiline": True, "dynamicPrompts": False, "tooltip": "Scene beats line by line (e.g. '3s: @1 turns to camera'). Blank lines mark shot cuts."}),
                "seconds": ("INT", {"default": 8, "min": 4, "max": 15, "step": 1, "tooltip": "Target duration in seconds."}),
            },
            "optional": {
                "clip": ("CLIP", {"tooltip": "Optional text model for automatic script tidying."}),
                "picture_1": ("IMAGE", {"tooltip": "Reference picture @1."}),
                "picture_2": ("IMAGE", {"tooltip": "Reference picture @2."}),
                "picture_3": ("IMAGE", {"tooltip": "Reference picture @3."}),
                "picture_4": ("IMAGE", {"tooltip": "Reference picture @4."}),
                "video": ("IMAGE", {"tooltip": "Optional input video frames."}),
                "video_sound": ("AUDIO", {"tooltip": "Optional video audio track."}),
                "voice": ("AUDIO", {"tooltip": "Optional speaker voice timbre clip (up to 15s)."}),
                "song": ("AUDIO", {"tooltip": "Optional background music track for timing & beat alignment."}),
                "camera": (["as typed", *CAMERAS], {"default": "as typed", "tooltip": "Camera motion preset."}),
                "look": (list(LOOKS), {"default": LOOKS[0], "tooltip": "Visual styling preset."}),
                "song_start": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 86400.0, "step": 0.1, "tooltip": "Music offset in seconds."}),
                "cut_on_beat": ("BOOLEAN", {"default": True, "tooltip": "Align timed cuts to nearest detected audio beats."}),
                "language": ("STRING", {"default": "English", "dynamicPrompts": False, "tooltip": "Spoken dialogue language tag."}),
                "job_1": (list(CAST_JOBS), {"default": "person", "tooltip": "Role of picture 1."}),
                "job_2": (list(CAST_JOBS), {"default": "person", "tooltip": "Role of picture 2."}),
                "job_3": (list(CAST_JOBS), {"default": "person", "tooltip": "Role of picture 3."}),
                "job_4": (list(CAST_JOBS), {"default": "thing", "tooltip": "Role of picture 4."}),
                "video_job": (list(VIDEO_JOBS), {"default": VIDEO_JOBS[0], "tooltip": "How input video is referenced."}),
                "sound": ("STRING", {"default": "", "dynamicPrompts": False, "tooltip": "Ambient foley / soundscape."}),
                "music": ("STRING", {"default": "", "dynamicPrompts": False, "tooltip": "Background score cues."}),
                "clip_sound": ("BOOLEAN", {"default": False, "tooltip": "Keep input video audio in output."}),
                "full_prompt": ("STRING", {"default": "", "multiline": True, "dynamicPrompts": False, "tooltip": "Manual full 6-section override when non-empty."}),
                "tidy": ("BOOLEAN", {"default": False, "tooltip": "Tidy script phrasing with wired CLIP when enabled."}),
            },
        }

    RETURN_TYPES = ("STRING", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "AUDIO", "AUDIO", "AUDIO", "AUDIO", "INT", "INT", "INT", "BOOLEAN")
    RETURN_NAMES = ("prompt", "picture_1", "picture_2", "picture_3", "picture_4", "video", "video_sound", "voice", "song", "song_under", "frames", "width", "height", "keeps_clip_sound")
    FUNCTION = "run"

    def run(
        self,
        script: str,
        seconds: int,
        clip=None,
        picture_1=None,
        picture_2=None,
        picture_3=None,
        picture_4=None,
        video=None,
        video_sound=None,
        voice=None,
        song=None,
        camera: str = "as typed",
        look: str = "from the picture",
        song_start: float = 0.0,
        cut_on_beat: bool = True,
        language: str = "English",
        job_1: str = "person",
        job_2: str = "person",
        job_3: str = "person",
        job_4: str = "thing",
        video_job: str = VIDEO_JOBS[0],
        sound: str = "",
        music: str = "",
        clip_sound: bool = False,
        full_prompt: str = "",
        tidy: bool = False,
    ):
        import torch

        empty_img = torch.zeros((1, 64, 64, 3), dtype=torch.float32)
        empty_aud = {"waveform": torch.zeros((1, 1, 1), dtype=torch.float32), "sample_rate": 44100}

        pics_in = [picture_1, picture_2, picture_3, picture_4]
        cast_refs = [(idx + 1, jb) for idx, (im, jb) in enumerate(zip(pics_in, (job_1, job_2, job_3, job_4))) if im is not None]

        beats: list[float] = []
        trimmed_song = empty_aud
        song_under = empty_aud
        trimmed_voice = _cut_audio_segment(voice, 0.0, VOICE_MAX_SEC, "voice") if voice is not None else empty_aud
        if song is not None:
            trimmed_song = _cut_audio_segment(song, float(song_start), float(seconds), "song")
            song_under = _level_song_under(trimmed_song)
            beats = detect_audio_beats(trimmed_song["waveform"][0].float().cpu().numpy(), int(trimmed_song["sample_rate"]))

        used_script = str(full_prompt or "").strip() or (_try_tidy_with_clip(script, clip) if tidy else script)
        sections = compile_director_prompt(
            used_script,
            int(seconds),
            cast_refs,
            video_job=video_job,
            has_video=video is not None,
            camera=camera,
            look=look,
            language=language,
            sound=sound,
            music=music,
            has_voice=voice is not None,
            has_song=song is not None,
            clip_sound=bool(clip_sound),
            beats=beats,
            do_cut_on_beat=bool(cut_on_beat),
        )
        prompt_text = str(full_prompt).strip() if str(full_prompt or "").strip() else join_six_sections(sections)

        src = video if video is not None else next((p for p in pics_in if p is not None), None)
        w, h = (int(src.shape[2]), int(src.shape[1])) if src is not None else (1344, 756)
        out_frames = snap_h3_frames(float(seconds), int(video.shape[0]) if video is not None else None)
        out_video = video[-KEEP_TAIL_FRAMES:] if (video is not None and video_job == "keep going") else (video if video is not None else empty_img)
        if video_sound is not None and video is not None and video_job == "keep going":
            sr = int(video_sound["sample_rate"])
            tail_s = round(KEEP_TAIL_FRAMES / H3_FPS * sr)
            out_vsound = {"waveform": video_sound["waveform"][..., -tail_s:], "sample_rate": sr}
        else:
            out_vsound = video_sound if video_sound is not None else empty_aud

        keeps_sound = bool(clip_sound) or (video is not None and video_job == "change something")
        out_song = empty_aud if voice is not None else trimmed_song

        return {
            "ui": {UI_KEY: [{"prompt": prompt_text, "beats": beats[:24], "frames": out_frames, "w": w, "h": h}]},
            "result": (
                prompt_text,
                picture_1 if picture_1 is not None else empty_img,
                picture_2 if picture_2 is not None else empty_img,
                picture_3 if picture_3 is not None else empty_img,
                picture_4 if picture_4 is not None else empty_img,
                out_video,
                out_vsound,
                trimmed_voice,
                out_song,
                song_under,
                out_frames,
                w,
                h,
                keeps_sound,
            ),
        }


NODE_CLASS_MAPPINGS = {"FRAMECRAFT_DirectorPrompt": FrameCraftDirectorPrompt}
NODE_DISPLAY_NAME_MAPPINGS = {"FRAMECRAFT_DirectorPrompt": "Director Script Prompt ◈"}
