"""Regression checks for non-destructive upstream staging."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("spatial_import", Path(__file__).with_name("port-spatial.py"))
spatial_import = importlib.util.module_from_spec(spec)
spec.loader.exec_module(spatial_import)


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.upstream = self.root / "upstream"
        for relative in ["src/app.js", "dist/mdx-lite.js", "dist/mdx-lite.css", "index.html", "LICENSE", "tests/model.test.js"]:
            file = self.upstream / relative
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(relative, encoding="utf-8")
        self.output = self.root / "snapshot"

    def test_stages_source_editor_tests_and_provenance(self):
        with patch.object(spatial_import, "git_output", side_effect=["commit-sha", " M src/app.js"]):
            result = spatial_import.stage_snapshot(self.upstream, self.output)
        self.assertEqual(result, self.output)
        self.assertEqual((self.output / "src/app.js").read_text(), "src/app.js")
        self.assertEqual((self.output / "tests/model.test.js").read_text(), "tests/model.test.js")
        manifest = spatial_import.json.loads((self.output / "upstream.json").read_text())
        self.assertEqual(manifest["commit"], "commit-sha")
        self.assertTrue(manifest["sourceWorkingTreeModified"])
        self.assertEqual(manifest["appSha256"], spatial_import.hashlib.sha256(b"src/app.js").hexdigest())

    def test_existing_snapshot_is_not_overwritten(self):
        self.output.mkdir()
        sentinel = self.output / "sentinel"
        sentinel.write_text("keep")
        with self.assertRaises(FileExistsError):
            spatial_import.stage_snapshot(self.upstream, self.output)
        self.assertEqual(sentinel.read_text(), "keep")
        self.assertEqual(list(self.output.iterdir()), [sentinel])

    def test_runtime_directory_is_rejected_before_any_writes(self):
        with self.assertRaises(ValueError):
            spatial_import.stage_snapshot(self.upstream, spatial_import.PROJECT_ROOT / "src/spatial")

    def test_missing_editor_leaves_no_partial_snapshot(self):
        (self.upstream / "dist/mdx-lite.js").unlink()
        with self.assertRaises(FileNotFoundError):
            spatial_import.stage_snapshot(self.upstream, self.output)
        self.assertFalse(self.output.exists())

    def test_snapshot_cannot_contain_or_be_inside_upstream(self):
        for target in [self.upstream / "snapshot", self.root]:
            with self.subTest(target=target), self.assertRaises(ValueError):
                spatial_import.stage_snapshot(self.upstream, target)


if __name__ == "__main__":
    unittest.main()
