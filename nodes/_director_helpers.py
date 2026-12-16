"""Scene script parsing, audio beat snapping, and 6-section prompt compiler."""

from __future__ import annotations

import math
import re

import numpy as np

SECTIONS = (
    "subject_definitions",
    "summary",
    "retention_analysis",
    "detailed_description",
    "overall_soundscape",
    "non_diegetic_music",
)

CAMERAS = (
    "locked steady",
    "slow push in",
    "slow pull out",
    "handheld follow",
    "pan left to right",
    "orbital circle",
)
LOOKS = (
    "from the picture",
    "cinematic film",
    "anime cel",
    "studio portrait",
    "vintage 35mm",
)
CAST_JOBS = ("person", "place", "outfit", "thing", "style", "start on it", "end on it")
VIDEO_JOBS = (
    "copy its moves",
    "swap the person",
    "keep going",
    "new voice",
    "change something",
)

_TIMED_LINE_RE = re.compile(
    r"^\s*(?:\[\s*|at\s+)?(?:(?P<m>\d+):(?P<s>\d\d(?:\.\d+)?)|(?P<n>\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s))\s*[\]:,\-]?\s*(?P<rest>.*)$",
    re.I,
)
_QUOTE_RE = re.compile(r'"([^"]+)"')
_CUT_TS_RE = re.compile(r"(\bAt )(\d\d):(\d\d\.\d{3})")

VOICE_MAX_SEC = 15.0
SONG_UNDER_RMS = 0.035
H3_FPS = 24
KEEP_TAIL_FRAMES = 44


def snap_h3_frames(seconds: float, frame_count: int | None = None) -> int:
    if frame_count is not None:
        n = min(int(frame_count), 15 * H3_FPS)
        return max(1, (n - 5) // 17) * 17 + 5
    return max(1, round((float(seconds) * H3_FPS - 5) / 17)) * 17 + 5


def split_six_sections(text: str) -> dict[str, str] | None:
    found: dict[str, list[str]] = {}
    cur = None
    for line in str(text or "").split("\n"):
        key = line.strip().rstrip(":")
        if line.strip().endswith(":") and key in SECTIONS:
            cur = found.setdefault(key, [])
        elif cur is not None:
            cur.append(line)
    if len(found) != len(SECTIONS):
        return None
    return {k: "\n".join(found[k]).strip() for k in SECTIONS}


def join_six_sections(parts: dict[str, str]) -> str:
    return "\n\n".join(f"{name}:\n{parts.get(name, '').strip()}" for name in SECTIONS)


def detect_audio_beats(waveform: np.ndarray, sample_rate: int, min_gap: float = 0.35) -> list[float]:
    """Detect simple onset energy peaks in seconds from mono or multi-channel audio array."""
    if waveform.size == 0 or sample_rate <= 0:
        return []
    mono = waveform.mean(axis=tuple(range(waveform.ndim - 1))) if waveform.ndim > 1 else waveform
    hop = max(128, int(sample_rate * 0.05))
    n_frames = len(mono) // hop
    if n_frames < 4:
        return []
    rms = np.sqrt(np.mean(mono[: n_frames * hop].reshape(n_frames, hop) ** 2, axis=1))
    flux = np.maximum(0.0, np.diff(rms, prepend=rms[0]))
    thresh = float(np.mean(flux) + 1.2 * np.std(flux))
    beats: list[float] = []
    last = -min_gap
    for i, val in enumerate(flux):
        t = i * (hop / float(sample_rate))
        if val > thresh and (t - last) >= min_gap:
            beats.append(round(t, 3))
            last = t
    return beats


def snap_cuts_to_beats(detailed: str, beats: list[float], gap: float = 0.4) -> str:
    if not beats:
        return detailed
    last = 0.0

    def _move(m: re.Match) -> str:
        nonlocal last
        t = int(m.group(2)) * 60 + float(m.group(3))
        cands = [b for b in beats if b >= last + gap]
        if cands:
            t = min(cands, key=lambda b: abs(b - t))
        last = t
        mm, ss = divmod(t, 60)
        return f"{m.group(1)}{int(mm):02d}:{ss:06.3f}"

    return _CUT_TS_RE.sub(_move, detailed)


def compile_director_prompt(
    script: str,
    seconds: int,
    cast_refs: list[tuple[int, str]],
    video_job: str | None = None,
    has_video: bool = False,
    camera: str = "as typed",
    look: str = "from the picture",
    language: str = "English",
    sound: str = "",
    music: str = "",
    has_voice: bool = False,
    has_song: bool = False,
    clip_sound: bool = False,
    beats: list[float] | None = None,
    do_cut_on_beat: bool = True,
) -> dict[str, str]:
    """Compile free-form director notes into the six structured scene sections."""
    existing = split_six_sections(script)
    if existing is not None:
        if do_cut_on_beat and beats:
            existing["detailed_description"] = snap_cuts_to_beats(existing["detailed_description"], beats)
        return existing

    lines_raw = str(script or "").replace("\r\n", "\n").split("\n")
    moments: list[tuple[float | None, str, bool]] = []
    new_cut = False
    for line in lines_raw:
        clean = line.strip()
        if not clean:
            if moments:
                new_cut = True
            continue
        m = _TIMED_LINE_RE.match(clean)
        if m and m.group("rest"):
            t = int(m.group("m")) * 60 + float(m.group("s")) if m.group("m") is not None else float(m.group("n"))
            clean = m.group("rest").strip()
        else:
            t = None
        moments.append((t, clean, new_cut))
        new_cut = False

    if not moments:
        raise ValueError("Director Script Prompt requires at least one scene description line.")

    # Resolve @1..@4 references to <Picture N>
    used_refs = sorted({int(n) for _, txt, _ in moments for n in re.findall(r"@([1-4])\b", txt)})
    if not used_refs and cast_refs:
        used_refs = [slot for slot, _ in cast_refs]
    slot_map = {slot: idx + 1 for idx, slot in enumerate(used_refs)}
    ref_jobs = {slot: job for slot, job in cast_refs}

    subj_lines = []
    for orig_slot, pic_num in slot_map.items():
        job = ref_jobs.get(orig_slot, "person")
        subj_lines.append(f"<Picture {pic_num}>: {job} reference.")
    if has_video:
        subj_lines.append(f"<Video 1>: video reference ({video_job}).")
    if has_voice:
        subj_lines.append("<Audio 1>: primary voice timbre reference.")
    if has_song:
        subj_lines.append(f"<Audio {2 if has_voice else 1}>: background score / beat reference.")

    # Assign monotonic timestamps across the clip duration.
    total_s = max(1.0, float(seconds))
    n_mom = len(moments)
    resolved: list[tuple[float, str, bool]] = []
    for idx, (t_opt, body, is_cut) in enumerate(moments):
        t_val = t_opt if t_opt is not None else (idx * total_s / max(1, n_mom))
        if idx > 0 and t_val <= resolved[-1][0]:
            t_val = resolved[-1][0] + 0.5
        t_val = min(total_s - 0.1, max(0.0, t_val))
        txt = re.sub(r"@([1-4])\b", lambda mm: f"<Picture {slot_map.get(int(mm.group(1)), int(mm.group(1)))}>", body)
        q = _QUOTE_RE.search(txt)
        if q:
            words = q.group(1).strip()
            txt = txt.replace(f'"{q.group(1)}"', f'<d>[{language}] {words}</d>')
        resolved.append((t_val, txt, is_cut))

    detail_rows = []
    for t_val, txt, is_cut in resolved:
        mm, ss = divmod(t_val, 60)
        prefix = "the camera cuts to " if is_cut else ""
        detail_rows.append(f"At {int(mm):02d}:{ss:06.3f}, {prefix}{txt}")

    detailed = " ".join(detail_rows)
    if do_cut_on_beat and beats:
        detailed = snap_cuts_to_beats(detailed, beats)

    tasks = ["video synthesis"]
    if has_video:
        tasks.append(str(video_job or "video ref"))
    if has_voice or has_song:
        tasks.append("audio reference")
    cam_note = f" Camera style: {camera}." if camera and camera != "as typed" else ""
    look_note = f" Visual look: {look}." if look and look != "from the picture" else ""

    return {
        "subject_definitions": "\n".join(subj_lines) if subj_lines else "No external subjects defined.",
        "summary": f"[{' + '.join(tasks)}] {seconds}s scene.{cam_note}{look_note}",
        "retention_analysis": "Consistent subject identity and motion continuity across timed beats.",
        "detailed_description": detailed,
        "overall_soundscape": str(sound or ("Synchronized ambient sound from <Video 1>." if clip_sound else "Natural scene ambience.")).strip(),
        "non_diegetic_music": str(music or ("Background music matching beat cues." if has_song else "None.")).strip(),
    }
