"""Small CPU-only regression fixtures for padding, mask alignment and media timing."""

import asyncio
import io
from fractions import Fraction
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from PIL import Image

from nodes import _video_helpers as video, node_video_transform as clip
from nodes._transform_engine import TransformSpec, transform_pil_frames, resize_transform_output
from nodes._inpaint_helpers import build_transform_stitcher
from nodes.node_load_extend_image import FrameCraftLoadExtendImage, EXTEND_FILL_MODES

try:
    import torch
except ImportError:
    torch = None

try:
    import av
except ImportError:
    av = None


@unittest.skipUnless(torch, "Requires PyTorch")
class Geometry(unittest.TestCase):
    def test_outer_grid(self):
        extend = FrameCraftLoadExtendImage().load_extend
        for w in range(80, 96):
            for h in range(48, 64):
                for mode in EXTEND_FILL_MODES if (w, h) == (81, 49) else ["mirror"]:
                    source = torch.ones((2, h, w, 3))
                    image, mask, cw, ch, stitch, ref = extend(
                        "", mode, "#000000", 0, 0, 16, 0, 0, 0, 0, 0, source)
                    self.assertEqual(tuple(image.shape[:3]), tuple(mask.shape))
                    self.assertEqual((cw, ch), ((w + 15)//16 * 16, (h + 15)//16 * 16))
                    self.assertEqual(tuple(mask.shape), (2, ch, cw))
                    x, y, r, b = stitch["source_bbox"]
                    self.assertEqual((x, y), ((cw-w)//2, (ch-h)//2))
                    self.assertTrue(torch.equal(image[:, y:b, x:r], ref))

    def test_resized_box_and_per_frame_masks(self):
        frames = [Image.new("RGBA", (81, 49), (255, 0, 0, a)) for a in (255, 0)]
        image, mask, geom, prompt = transform_pil_frames(frames, TransformSpec(pad_left=4, pad_bottom=2))
        self.assertEqual(geom["source_bbox"], (5, 2, 86, 51))
        image, mask, _ = resize_transform_output(image, mask, prompt, 0.1, "bilinear", 8)
        stitch = build_transform_stitcher(image, mask, geom, 0, 0)
        self.assertTrue(torch.equal(stitch["blend_mask"], mask))
        self.assertNotEqual(mask[0].mean(), mask[1].mean())
        w, h = stitch["full_size"]
        self.assertEqual(stitch["source_bbox"],
                         (round(5*w/88), round(2*h/56), round(86*w/88), round(51*h/56)))

    def test_count_snap(self):
        for n in range(1, 361):
            for step in [4, 8]:
                self.assertEqual(clip.snap_frame_count(n, f"{step}n+1"), ((n-1)//step)*step+1)


def media(offset=0, audio=True, codec="pcm_s16le"):
    fp = io.BytesIO()
    with av.open(fp, "w", format="matroska") as sink:
        v = sink.add_stream("ffv1", rate=24)
        v.width = v.height = 64
        v.pix_fmt = "bgr0"
        if audio:
            a = sink.add_stream(codec, rate=48000)
            a.layout = "stereo"
        for i in range(48):
            f = av.VideoFrame.from_ndarray(np.full((64, 64, 3), i, np.uint8), format="rgb24")
            f.pts, f.time_base = i, Fraction(1, 24)
            sink.mux(v.encode(f))
            if audio:
                samples = np.stack([np.full(2000, i/64, np.float32), np.full(2000, -0.25, np.float32)])
                frame = av.AudioFrame.from_ndarray(samples, format="fltp", layout="stereo")
                frame.sample_rate = 48000
                frame.pts, frame.time_base = 2000*i + offset, Fraction(1, 48000)
                sink.mux(a.encode(frame))
        sink.mux(v.encode())
        if audio:
            sink.mux(a.encode())
    return fp.getvalue()


@unittest.skipUnless(torch and av, "Requires PyTorch and PyAV")
class Audio(unittest.TestCase):
    def fixture(self, **kwargs):
        data, original = media(**kwargs), av.open
        return patch.object(av, "open", lambda *args, **kw: original(io.BytesIO(data)))

    def test_stereo_cap_step_seek_and_snap(self):
        with self.fixture(), patch.object(clip, "_resolve_video_source", return_value=Path("fixture")):
            for options, samples, first in [
                ({}, 96000, 0), (dict(max_frames=6), 12000, 0),
                (dict(single_frame=True), 2000, 0),
                (dict(start_seconds=0.5, every_nth=2, max_frames=6), 24000, 12),
            ]:
                waveform = video.decode_video_range(Path("fixture"), **options)[1]["waveform"]
                self.assertEqual(tuple(waveform.shape), (1, 2, samples))
                self.assertAlmostEqual(waveform[0, 0, 0].item(), first/64)
                self.assertAlmostEqual(waveform[0, 1, -1].item(), -0.25)
            result = asyncio.run(clip.FrameCraftVideoTransformClip().load_transform(
                "fixture", "x", "", 0., 0., frame_snap="8n+1", max_frames=12))
            self.assertEqual(result[3], 9)
            self.assertEqual(tuple(result[2]["waveform"].shape), (1, 2, 18000))

    def test_compressed_audio_keeps_initial_packet(self):
        with self.fixture(codec="aac"):
            data = video.decode_video_range(Path("fixture"), max_frames=6)[1]
            self.assertEqual(tuple(data["waveform"].shape), (1, 2, 12000))

    def test_missing_late_and_interrupted_audio(self):
        with self.fixture(audio=False):
            data = video.decode_video_range(Path("fixture"), single_frame=True)[1]
            self.assertEqual(tuple(data["waveform"].shape), (1, 2, 1))
        with self.fixture(offset=6000):
            audio = video.decode_video_range(Path("fixture"), max_frames=6)[1]
            self.assertEqual(audio["waveform"].shape[-1], 6000)
        with self.fixture(), patch.object(video, "raise_if_interrupted", side_effect=[None, RuntimeError("stop")]):
            with self.assertRaisesRegex(RuntimeError, "stop"):
                video.decode_video_range(Path("fixture"), single_frame=True)


if __name__ == "__main__":
    unittest.main()
