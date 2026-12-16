"""Verify full package import, zero failed modules, and valid ComfyUI node schemas."""

from __future__ import annotations

import importlib.util
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def _load_pack():
    pkg_name = "framecraft_test_pkg"
    spec = importlib.util.spec_from_file_location(
        pkg_name,
        ROOT / "__init__.py",
        submodule_search_locations=[str(ROOT)],
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules[pkg_name] = mod
    spec.loader.exec_module(mod)
    return mod


class PackImportTests(unittest.TestCase):
    def test_pack_loads_all_63_nodes_without_errors(self):
        pack = _load_pack()
        self.assertEqual(pack._failed_modules, [])
        self.assertEqual(len(pack.NODE_CLASS_MAPPINGS), 63)
        self.assertEqual(set(pack.NODE_CLASS_MAPPINGS), set(pack.NODE_DISPLAY_NAME_MAPPINGS))
        self.assertEqual(pack.WEB_DIRECTORY, "./js")

        for key, cls in pack.NODE_CLASS_MAPPINGS.items():
            self.assertTrue(key.startswith("FRAMECRAFT_"), key)
            self.assertTrue(cls.CATEGORY.startswith("◈ FrameCraft/"), f"{key}: {cls.CATEGORY}")
            self.assertTrue(hasattr(cls, cls.FUNCTION), f"{key} missing {cls.FUNCTION}")
            schema = cls.INPUT_TYPES()
            self.assertIn("required", schema)
            disp = pack.NODE_DISPLAY_NAME_MAPPINGS[key]
            self.assertTrue(disp.endswith(" ◈"), f"{key}: {disp}")


if __name__ == "__main__":
    unittest.main()
