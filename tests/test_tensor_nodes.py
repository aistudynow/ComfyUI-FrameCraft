"""Integration tests exercising PyTorch tensor nodes end-to-end on CPU."""

from __future__ import annotations

import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def _torch_imports_cleanly() -> bool:
    res = subprocess.run([sys.executable, "-c", "import torch"], capture_output=True, timeout=30)
    return res.returncode == 0


HAS_TORCH = _torch_imports_cleanly()
if HAS_TORCH:
    import torch


@unittest.skipUnless(HAS_TORCH, "PyTorch unavailable or OpenMP runtime conflict in active Python")
class TensorNodesTests(unittest.TestCase):
    def test_resize_align_and_size(self):
        from nodes.node_image_resize import FrameCraftImageResize
        from nodes.node_align_image import FrameCraftAlignImage
        from nodes.node_image_size import FrameCraftImageSize

        img = torch.rand((2, 64, 96, 3))
        mask = torch.ones((2, 64, 96))
        resized, rmask, rw, rh = FrameCraftImageResize().resize(
            img, "width+height", 128, 128, 0, 1.0, 1.0, "pad", "#112233", 16, "bilinear", mask=mask
        )
        self.assertEqual((rw, rh), (128, 128))
        self.assertEqual(tuple(resized.shape), (2, 128, 128, 3))
        self.assertEqual(tuple(rmask.shape), (2, 128, 128))

        aligned, aw, ah = FrameCraftAlignImage().align(torch.rand((1, 50, 70, 3)), "pad", 16)
        self.assertEqual((aw % 16, ah % 16), (0, 0))

        measured = FrameCraftImageSize().measure(aligned)["result"]
        self.assertEqual(measured, (aw, ah, max(aw, ah), min(aw, ah), 1))

    def test_inpaint_crop_stitch_and_tiles(self):
        from nodes.node_inpaint_crop_stitch import FrameCraftInpaintCrop, FrameCraftInpaintStitch
        from nodes.node_tile_upscale import FrameCraftTileSplit, FrameCraftTileMerge

        img = torch.rand((1, 128, 128, 3))
        mask = torch.zeros((1, 128, 128))
        mask[:, 48:80, 48:80] = 1.0

        crop_img, crop_mask, stitcher = FrameCraftInpaintCrop().crop(img, mask, 1.25, 16, 32)
        self.assertEqual(crop_img.ndim, 4)
        self.assertEqual(crop_mask.ndim, 3)

        stitched, blend = FrameCraftInpaintStitch().stitch(crop_img * 0.8, stitcher, color_match=True, seam="classic")
        self.assertEqual(tuple(stitched.shape), (1, 128, 128, 3))
        self.assertEqual(tuple(blend.shape), (1, 128, 128))
        self.assertTrue(torch.allclose(stitched[:, 0:10, 0:10, :], img[:, 0:10, 0:10, :], atol=1e-4))

        tiles, t_stitcher, before, ow, oh, _ = FrameCraftTileSplit().split(img, 0.05, tile_megapixels=0.25, overlap=16, multiple=16)
        merged_list = FrameCraftTileMerge().merge(tiles, t_stitcher, keep_colors=0.5)[0]
        self.assertEqual(tuple(merged_list[0].shape), (1, oh, ow, 3))

    def test_finish_and_compare_nodes(self):
        from nodes.node_color_transfer import FrameCraftColorTransfer
        from nodes.node_film_grain import FrameCraftFilmGrain
        from nodes.node_detail_restore import FrameCraftDetailRestore
        from nodes.node_alpha_cutout import FrameCraftAlphaCutout
        from nodes.node_compare_studio import FrameCraftCompareStudio

        a = torch.rand((2, 64, 64, 3))
        b = torch.rand((2, 64, 64, 3))
        m = torch.ones((2, 64, 64))

        for method in ("lab", "rgb", "mkl", "histogram", "kept"):
            res = FrameCraftColorTransfer().transfer(a, 0.8, method, "reference", False, reference=b, preview=False)["result"]
            self.assertEqual(tuple(res[0].shape), (2, 64, 64, 3))

        grain = FrameCraftFilmGrain().grain(a, 0.25, 1.5, 0.35, 0.2, True, 42, preview=False)["result"][0]
        self.assertEqual(tuple(grain.shape), (2, 64, 64, 3))

        detail = FrameCraftDetailRestore().restore(a * 0.9, b, 3, 0.5, False, preview=False)["result"][0]
        self.assertEqual(tuple(detail.shape), (2, 64, 64, 3))

        rgba, alpha = FrameCraftAlphaCutout().cutout(a, m, "white", 0, 2, True, preview=False)["result"]
        self.assertEqual(tuple(rgba.shape), (2, 64, 64, 4))
        self.assertEqual(tuple(alpha.shape), (2, 64, 64))

        cmp_a, cmp_b, diff = FrameCraftCompareStudio().compare(a, b)["result"]
        self.assertEqual(tuple(diff.shape), (2, 64, 64, 3))

    def test_batch_toolbox_realign_interpolate_and_touch_mask(self):
        from nodes.node_batch_ops import FrameCraftEveryNthFrame, FrameCraftMergeBatches, FrameCraftSplitBatch
        from nodes.node_pick_frame import FrameCraftPickFrame
        from nodes.node_image_toolbox import FrameCraftImageToolbox
        from nodes.node_frame_interpolate import FrameCraftFrameInterpolate
        from nodes.node_touch_mask import FrameCraftTouchMask
        from nodes.node_realign_source import FrameCraftRealignSource

        batch = torch.rand((6, 64, 64, 3))
        thinned, fps_out = FrameCraftEveryNthFrame().select(batch, 2, 0, fps=24.0)
        self.assertEqual(thinned.shape[0], 3)
        self.assertAlmostEqual(fps_out, 12.0)

        head, tail = FrameCraftSplitBatch().split(batch, 2)
        self.assertEqual((head.shape[0], tail.shape[0]), (2, 4))
        merged = FrameCraftMergeBatches().merge(head, tail, "resize to a")[0]
        self.assertEqual(tuple(merged.shape), (6, 64, 64, 3))

        last_frame = FrameCraftPickFrame().pick_frame(batch, -1, preview=False)[0]
        self.assertEqual(tuple(last_frame.shape), (1, 64, 64, 3))

        sheet = torch.zeros((1, 40, 120, 3))
        sheet[:, 8:32, 8:28, :] = 1.0
        sheet[:, 8:32, 68:88, :] = 0.8
        panels, _ = FrameCraftImageToolbox().run(sheet, "split sheet at gaps", 2)
        self.assertEqual(panels.shape[0], 2)
        piece, rest = FrameCraftImageToolbox().run(torch.rand((1, 64, 64, 3)), "cut a piece", 1, width=32, height=64, position="left")
        self.assertEqual((piece.shape[2], rest.shape[2]), (32, 32))

        interp, out_fps = FrameCraftFrameInterpolate().interpolate(batch, 24.0, 48.0, "blend", 0.35, 4)
        self.assertEqual(interp.shape[0], 12)
        self.assertAlmostEqual(out_fps, 48.0)

        touches = '{"items":[{"kind":"paint","add":true,"radius":12,"points":[[0.5,0.5],[0.6,0.6]]}]}'
        tmask, rgba, _ = FrameCraftTouchMask().pick(torch.rand((1, 64, 64, 3)), touches=touches)["result"]
        self.assertEqual(tuple(tmask.shape), (1, 64, 64))
        self.assertEqual(tuple(rgba.shape), (1, 64, 64, 4))
        self.assertGreater(float(tmask.max()), 0.5)

        yy, xx = torch.meshgrid(torch.arange(256).float(), torch.arange(256).float(), indexing="ij")
        src_big = torch.zeros((1, 256, 256, 3))
        for cx, cy, r, col in ((48, 48, 20, 0.9), (200, 52, 22, 0.8), (56, 196, 22, 0.7), (196, 196, 24, 1.0), (128, 128, 28, 0.6), (128, 52, 18, 0.85), (56, 124, 18, 0.75), (200, 128, 18, 0.95), (128, 200, 18, 0.65)):
            src_big[0, ((xx - cx) ** 2 + (yy - cy) ** 2) < r ** 2] = col
        shifted = torch.roll(src_big, shifts=(4, 5), dims=(1, 2))
        realigned, empty, report = FrameCraftRealignSource().realign(shifted, src_big, "zoom + shift", "edge", 20.0)
        self.assertEqual(tuple(realigned.shape), (1, 256, 256, 3))
        self.assertIn("realigned", report.lower())
        self.assertIn("shift", report.lower())

    def test_save_video_browser_preview_for_archival_codecs(self):
        import asyncio
        import importlib.util
        import tempfile
        from types import SimpleNamespace

        if importlib.util.find_spec("av") is None:
            self.skipTest("PyAV unavailable")

        from nodes import _media_helpers
        from nodes.node_save_video import FrameCraftSaveVideo

        prev_fp = _media_helpers.folder_paths
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = pathlib.Path(tmp) / "output"
            tmp_dir = pathlib.Path(tmp) / "temp"
            out_dir.mkdir()
            tmp_dir.mkdir()
            _media_helpers.folder_paths = SimpleNamespace(
                get_output_directory=lambda: str(out_dir),
                get_temp_directory=lambda: str(tmp_dir),
                get_input_directory=lambda: str(tmp_dir),
            )
            try:
                frames = torch.rand((4, 32, 32, 3))
                node = FrameCraftSaveVideo()

                mkv_out = asyncio.run(node.save(frames, 12.0, "unit/lossless", "mkv ffv1", 18, False, False))
                self.assertEqual(mkv_out["ui"]["animated"], (True,))
                self.assertNotIn("images", mkv_out["ui"])
                fc_mkv = mkv_out["ui"]["fc_video"][0]
                disp_mkv = fc_mkv["preview"]
                self.assertTrue(fc_mkv["filename"].endswith(".mkv"))
                self.assertEqual(fc_mkv["type"], "output")
                self.assertEqual(mkv_out["result"][0], f"unit/{fc_mkv['filename']}")
                self.assertTrue((out_dir / "unit" / fc_mkv["filename"]).is_file())
                self.assertEqual(disp_mkv["type"], "temp")
                self.assertEqual(disp_mkv["subfolder"], "framecraft_preview")
                self.assertTrue(disp_mkv["filename"].endswith(".mp4"))
                self.assertTrue((tmp_dir / "framecraft_preview" / disp_mkv["filename"]).is_file())

                mp4_out = asyncio.run(node.save(frames, 12.0, "unit/web", "mp4 h264", 18, False, False))
                fc_mp4 = mp4_out["ui"]["fc_video"][0]
                self.assertEqual(mp4_out["ui"]["animated"], (True,))
                self.assertNotIn("images", mp4_out["ui"])
                self.assertNotIn("preview", fc_mp4)
                self.assertTrue((out_dir / "unit" / fc_mp4["filename"]).is_file())
            finally:
                _media_helpers.folder_paths = prev_fp


if __name__ == "__main__":
    unittest.main()
