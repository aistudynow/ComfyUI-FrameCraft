"""Tests for registry contract, security path rules, and safe math/curve/tile helpers."""

from __future__ import annotations

import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from registry_contract import class_mapping_keys, mapping_problems, module_list
from nodes._route_errors import error_detail, safe_route_error
from nodes._resize_helpers import compute_target_box, snap_multiple
from nodes._tile_helpers import describe_plan, plan_tiles
from nodes._media_helpers import parse_color_rgb, resolve_output_root
from nodes._image_save_helpers import fill_name_tokens, sanitize_filename
from nodes.node_math_expression import safe_eval_math
from nodes.node_strength_curve import evaluate_curve, parse_points
from nodes.node_step_preview import inject_step_preview, wants_step_preview
from nodes.node_close_tabs import FrameCraftCloseTabs, build_close_tabs_payload, normalize_close_args


class RegistryAndHelpersTests(unittest.TestCase):
    def test_all_node_modules_keep_registry_contract(self):
        node_files = sorted((ROOT / "nodes").glob("node_*.py"))
        self.assertEqual(len(node_files), 51)
        for p in node_files:
            probs = mapping_problems(p.read_text(encoding="utf-8"), p.name)
            self.assertEqual(probs, [], msg=f"{p.name}: {probs}")
        listed = module_list((ROOT / "__init__.py").read_text(encoding="utf-8"))
        self.assertEqual(listed, {p.stem for p in node_files})

    def test_route_errors_strip_server_paths(self):
        err = RuntimeError(r"Cannot open C:\secret\folder\file.png")
        self.assertEqual(safe_route_error(err, "Failed safely."), "Failed safely.")
        self.assertEqual(error_detail(err), "RuntimeError")
        ok_err = ValueError("Value must be positive.")
        self.assertEqual(safe_route_error(ok_err), "Value must be positive.")

    def test_output_root_containment(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            safe = resolve_output_root("sets/portraits", root)
            self.assertTrue(safe.is_relative_to(root.resolve()))
            for bad in ("../escape", "C:/windows", "~/home", "sub/../../out"):
                with self.assertRaises(ValueError):
                    resolve_output_root(bad, root)

    def test_math_expression_safe_ast(self):
        self.assertAlmostEqual(safe_eval_math("a * 2 + min(b, c)", a=10, b=5, c=3), 23.0)
        self.assertAlmostEqual(safe_eval_math("ceil(a / 32) * 32", a=100), 128.0)
        self.assertAlmostEqual(safe_eval_math("clamp(a, 0, 10)", a=25), 10.0)
        for bad in ("__import__('os').system('echo')", "open('x')", "a ** 5000", "unknown + 1"):
            with self.assertRaises(ValueError):
                safe_eval_math(bad)

    def test_resize_and_tile_planning(self):
        self.assertEqual(snap_multiple(100, 32), 96)
        self.assertEqual(snap_multiple(115, 32), 128)
        w, h = compute_target_box(1920, 1080, "longest_edge", 0, 0, 1024, 1.0, 1.0, 16)
        self.assertEqual(w, 1024)
        self.assertEqual(h % 16, 0)

        single = plan_tiles(1024, 1024, 1.0, 2.0, 128, 32, 8.0)
        self.assertEqual(len(single["boxes"]), 1)
        multi = plan_tiles(1024, 1024, 8.0, 2.0, 128, 32, 8.0)
        self.assertGreater(len(multi["boxes"]), 1)
        self.assertIn("overlapping tiles", describe_plan(multi))

    def test_strength_curve_and_step_preview(self):
        pts = parse_points("[[0.0, 1.0], [1.0, 0.0]]")
        vals = evaluate_curve(pts, low=0.2, high=1.0, samples=5)
        self.assertEqual(len(vals), 5)
        self.assertAlmostEqual(vals[0], 1.0)
        self.assertAlmostEqual(vals[-1], 0.2)

        prompt = {"1": {"class_type": "FRAMECRAFT_StepPreview", "inputs": {}}}
        self.assertTrue(wants_step_preview(prompt))
        injected = inject_step_preview({"prompt": prompt}, "none")
        self.assertEqual(injected["extra_data"]["preview_method"], "auto")

    def test_color_and_filename_helpers(self):
        self.assertEqual(parse_color_rgb("#6c7bff"), (108, 123, 255))
        self.assertEqual(parse_color_rgb("0.5, 0.0, 1.0"), (128, 0, 255))
        self.assertEqual(sanitize_filename('sub/bad:name*?.png'), "sub/bad_name__.png")
        self.assertIn("1024", fill_name_tokens("shot_%width%x%height%", 1024, 768))

    def test_close_tabs_node_contract_and_payload(self):
        self.assertEqual(normalize_close_args("keep_active", "button_and_execute", False), ("keep_active", "button_and_execute", False))
        self.assertEqual(normalize_close_args("bad_scope", "bad_trig", 1), ("all_tabs", "button_only", True))
        payload = build_close_tabs_payload("all_tabs", "button_and_execute", True)
        self.assertEqual(payload, {"scope": "all_tabs", "trigger": "button_and_execute", "force_discard": True, "execute": True})
        node = FrameCraftCloseTabs()
        out = node.run(scope="keep_active", trigger="button_and_execute", force_discard=True, passthrough="ok")
        self.assertEqual(out["result"], ("ok",))
        self.assertEqual(out["ui"]["fc_close_tabs"][0]["scope"], "keep_active")
        self.assertTrue(out["ui"]["fc_close_tabs"][0]["execute"])
        self.assertNotEqual(FrameCraftCloseTabs.IS_CHANGED(trigger="button_and_execute"), FrameCraftCloseTabs.IS_CHANGED(trigger="button_and_execute"))

    def test_new_studio_node_helpers(self):
        from nodes.node_prompt_lines import split_prompt_lines
        from nodes.node_prompt_matrix import resolve_prompt_matrix
        from nodes.node_photo_camera import solve_photo_camera
        from nodes._layout_helpers import bounding_boxes, parse_layout, prompt_elements, turned_mask_rows
        from nodes._director_helpers import compile_director_prompt, join_six_sections, snap_h3_frames
        from nodes._folder_helpers import clean_folder, pick_indices
        from nodes._audio_helpers import compute_audio_window
        from nodes.node_video_transform import snap_frame_count
        from nodes.node_pause_shot import answer_pause_gate

        self.assertEqual(split_prompt_lines("1. cat\n2. dog\n\n- bird"), ["cat", "dog", "bird"])
        p1, picks1 = resolve_prompt_matrix("a {red|blue} {hat|coat}", 99)
        p2, picks2 = resolve_prompt_matrix("a {red|blue} {hat|coat}", 99)
        self.assertEqual((p1, picks1), (p2, picks2))

        cam = solve_photo_camera((200, 100, 700, 600), (1024, 1024), 55.0, 2048)
        self.assertGreater(cam["crop_fov"], 10.0)
        self.assertGreater(cam["strip_width"], 100)

        regs, _ = parse_layout('{"v":1,"boxes":[{"x":0.1,"y":0.2,"w":0.4,"h":0.3,"type":"text","text":"HI","desc":"bold","angle":15}]}')
        self.assertEqual(len(bounding_boxes(regs, 1000, 1000)[0]), 1)
        self.assertIn("tilted", prompt_elements(regs)[0]["desc"])
        self.assertGreater(len(turned_mask_rows(regs, 200, 200)), 10)

        secs = compile_director_prompt("0s: @1 smiles\n\n2s: @1 says \"Hello!\"", 8, [(1, "person")])
        joined = join_six_sections(secs)
        self.assertIn("<Picture 1>", joined)
        self.assertIn("<d>[English] Hello!</d>", joined)
        self.assertEqual(snap_h3_frames(8.0), 192)
        self.assertEqual(snap_frame_count(50, "8n+1"), 49)

        with self.assertRaises(ValueError):
            clean_folder("../secret")
        self.assertEqual(pick_indices(5, 6, "one per run", "start over"), [0])
        self.assertEqual(compute_audio_window(2.0, 20.0, 5.0)["end"], 7.0)
        st, _ = answer_pause_gate({"node": "missing", "action": "continue"})
        self.assertEqual(st, 409)

    def test_seed_ui_echo_contract(self):
        from nodes.node_seed import FrameCraftSeed

        out = FrameCraftSeed().get_seed(767425881343200, "fixed")
        self.assertEqual(out["ui"]["seed"], [767425881343200])
        self.assertEqual(out["result"], (767425881343200,))

    def test_model_frames_and_math_and_save_video_audio(self):
        from nodes.node_video_frames import FrameCraftVideoFrames, VIDEO_MODEL_NAMES

        vf = FrameCraftVideoFrames()
        self.assertEqual(vf.calculate(VIDEO_MODEL_NAMES[0], 5.0), (124, 5.0, 5.1667, 24.0, 24))
        self.assertEqual(vf.calculate(VIDEO_MODEL_NAMES[0], 10.0)[0], 243)
        self.assertEqual(vf.calculate(VIDEO_MODEL_NAMES[0], 15.0)[0], 362)
        self.assertEqual(vf.calculate("Wan 2.1 / 2.2 (16 fps · 4n+1)", 5.0)[0], 81)
        self.assertEqual(vf.calculate("LTX-Video / LTX-2 (24 fps · 8n+1)", 5.0)[0], 121)

        # Multiline math expression up to 4096 chars & zero/negative checks
        val = safe_eval_math("max(5, round(a * 24))\n+ (5 - (max(5, round(a * 24)) % 17)) % 17", a=5.0)
        self.assertEqual(val, 124.0)
        with self.assertRaises(ValueError):
            safe_eval_math("a / 0", a=1.0)
        with self.assertRaises(ValueError):
            safe_eval_math("sqrt(-4)")

        from nodes._video_helpers import _prepare_audio
        self.assertIsNone(_prepare_audio(None))


if __name__ == "__main__":
    unittest.main()
