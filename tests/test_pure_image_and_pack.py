"""Pure PIL/NumPy tests for transform engine, mask hole fill, and image saving."""

from __future__ import annotations

import pathlib
import sys
import tempfile
import unittest
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from nodes._image_save_helpers import encode_and_save_image
from nodes.node_mask_refine import _fill_interior_holes
from nodes._single_copy import pick_copy, second_copy_notice


class PureImageAndPackTests(unittest.TestCase):
    def test_fill_interior_holes_keeps_border_open_and_fills_inside(self):
        arr = np.zeros((16, 16), dtype=np.float32)
        arr[3:13, 3:13] = 1.0
        arr[6:10, 6:10] = 0.0  # enclosed hole
        filled = _fill_interior_holes(arr)
        self.assertEqual(filled[8, 8], 1.0)
        self.assertEqual(filled[0, 0], 0.0)

    def test_encode_png_and_webp_lossless(self):
        img = np.zeros((32, 32, 3), dtype=np.float32)
        img[:, :, 0] = 0.4
        img[:, :, 2] = 0.9
        with tempfile.TemporaryDirectory() as tmp:
            p_png = pathlib.Path(tmp) / "out.png"
            p_webp = pathlib.Path(tmp) / "out.webp"
            encode_and_save_image(img, p_png, "png", prompt_meta={"1": {}}, save_metadata=True)
            encode_and_save_image(img, p_webp, "webp lossless", save_metadata=False)
            self.assertTrue(p_png.is_file() and p_png.stat().st_size > 0)
            self.assertTrue(p_webp.is_file() and p_webp.stat().st_size > 0)
            with Image.open(p_png) as opened:
                self.assertIn("prompt", opened.info)

    def test_single_copy_picks_newest_version(self):
        copies = [
            {"folder": "/a/ComfyUI-FrameCraft", "version": "1.0.0", "guarded": True},
            {"folder": "/a/framecraft-nodes", "version": "1.2.0", "guarded": True},
        ]
        chosen = pick_copy(copies)
        self.assertEqual(chosen["version"], "1.2.0")
        notice = second_copy_notice("/a/ComfyUI-FrameCraft", "1.0.0", chosen)
        self.assertIn("installed twice", notice["summary"])


if __name__ == "__main__":
    unittest.main()
