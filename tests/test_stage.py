import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from fetch_firmware import (  # noqa: E402
    COPY_DIRS,
    ROOT_FILES,
    PresetError,
    page_dependencies,
    stage_site,
)

ROOT = Path(__file__).resolve().parents[1]


class StageSiteTest(unittest.TestCase):
    def test_dashboard_files_are_part_of_the_site_copy(self):
        deps = page_dependencies(ROOT)
        for name in ("index.html", "dashboard.html", "dashboard.js", "app.js", "styles.css", "lib/watch.js"):
            self.assertIn(name, deps)
        root_pages = {name for name in deps if "/" not in name}
        missing = root_pages - set(ROOT_FILES)
        self.assertEqual(missing, set(), f"root files not copied into _site: {sorted(missing)}")

    def test_stage_site_writes_the_dashboard(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self._project_copy(Path(tmp))
            site = Path(tmp) / "site"
            stage_site(root, site)
            for name in ("dashboard.html", "dashboard.js", "styles.css", "lib/watch.js", "index.html", "app.js"):
                self.assertTrue((site / name).is_file(), name)

    def test_a_root_page_left_out_of_the_copy_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "root"
            root.mkdir()
            (root / "manifest").mkdir()
            (root / "manifest" / "presets.json").write_text("{}\n", encoding="utf-8")
            (root / "manifest" / "resolved.json").write_text("{}\n", encoding="utf-8")
            for name in ROOT_FILES:
                text = "<!doctype html><title>page</title>\n" if name.endswith(".html") else ""
                (root / name).write_text(text, encoding="utf-8")
            for name in COPY_DIRS:
                (root / name).mkdir()
            (root / "extra.html").write_text("<!doctype html><title>extra</title>\n", encoding="utf-8")
            with self.assertRaises(PresetError) as caught:
                stage_site(root, Path(tmp) / "site")
            self.assertIn("extra.html", str(caught.exception))

    def _project_copy(self, tmp):
        root = tmp / "root"
        root.mkdir()
        for name in ROOT_FILES:
            shutil.copy2(ROOT / name, root / name)
        for name in COPY_DIRS:
            shutil.copytree(ROOT / name, root / name)
        manifest = root / "manifest"
        manifest.mkdir()
        (manifest / "presets.json").write_text("{}\n", encoding="utf-8")
        (manifest / "resolved.json").write_text("{}\n", encoding="utf-8")
        return root


if __name__ == "__main__":
    unittest.main()
