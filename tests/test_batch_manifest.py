from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import batch_close  # noqa: E402
import batch_manifest  # noqa: E402


class BatchManifestTests(unittest.TestCase):
    def manifest(self) -> dict:
        return {
            "mode": "review-and-repair",
            "branch": "codex/sample-batch",
            "base_sha": "a" * 40,
            "targets": {"sample-paper": "pending"},
        }

    def test_manifest_round_trip_and_strict_keys(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "batch.yaml"
            value = self.manifest()
            batch_manifest.write_manifest(path, value)
            self.assertEqual(batch_manifest.read_manifest(path), value)

            path.write_text(
                path.read_text(encoding="utf-8")
                + "mode: draft-only\n",
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "duplicate key 'mode'"):
                batch_manifest.read_manifest(path)

            value["schema_version"] = 1
            batch_manifest.write_manifest(path, value)
            with self.assertRaisesRegex(
                ValueError,
                "manifest must contain exactly",
            ):
                batch_manifest.read_manifest(path)

    def test_manifest_rejects_yaml_type_lookalikes_with_value_errors(self) -> None:
        invalid_values = (
            {"mode": ["draft-only"]},
            {"base_sha": ["a" * 40]},
            {"targets": {"sample-paper": ["pending"]}},
        )
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "batch.yaml"
            for update in invalid_values:
                with self.subTest(update=update):
                    value = self.manifest()
                    value.update(update)
                    batch_manifest.write_manifest(path, value)
                    with self.assertRaises(ValueError):
                        batch_manifest.read_manifest(path)

    def test_draft_only_manifest_rejects_reviewed_state(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "batch.yaml"
            value = self.manifest()
            value["mode"] = "draft-only"
            value["targets"]["sample-paper"] = "reviewed"
            batch_manifest.write_manifest(path, value)
            with self.assertRaisesRegex(ValueError, "draft-only batch"):
                batch_manifest.read_manifest(path)

    def test_shared_checkout_recovery_and_closure(self) -> None:
        def git(*args: str) -> str:
            return subprocess.check_output(
                ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", *args],
                text=True,
            ).strip()

        def batch(*args: str) -> None:
            options = batch_manifest.parser().parse_args([*args, "--manifest", manifest])
            options.func(options)

        manifest = "tmp/batches/test.yaml"
        target = ("--paper-id", "sample-paper")
        with tempfile.TemporaryDirectory() as temporary, chdir(temporary), patch("builtins.print") as output:
            git("init", "-q", "-b", "papers-test")
            Path(".gitignore").write_text("tmp/\n")
            git("add", ".")
            git("commit", "-qm", "base")
            base = git("rev-parse", "HEAD")
            metadata = Path("papers/area/sample-paper/paper.yaml")
            metadata.parent.mkdir(parents=True)
            metadata.write_text("reading_status: translated\n")
            init = ("init", "--mode", "review-and-repair", "--base-sha", base, *target)
            with self.assertRaisesRegex(ValueError, "must be clean"):
                batch(*init)
            git("add", ".")
            git("commit", "-qm", "ingest")
            batch(*init)
            with self.assertRaisesRegex(ValueError, "requires a paper ID"):
                batch("check", "--expected-state", "pending")
            batch("set-state", *target, "--state", "blocked")
            git("switch", "-qc", "other")
            with self.assertRaisesRegex(ValueError, "another branch"):
                batch("check")
            git("commit", "--allow-empty", "-qm", "unrelated")
            other = git("rev-parse", "HEAD")
            git("switch", "-q", "papers-test")
            with self.assertRaisesRegex(ValueError, "not an ancestor"):
                batch_manifest.check_manifest(
                    {**batch_manifest.read_manifest(Path(manifest)), "base_sha": other},
                    Path.cwd(), "papers-test",
                )
            batch("check", *target, "--expected-state", "blocked")
            output.assert_called_with("sample-paper: blocked reading_status=translated rating=missing")
            with self.assertRaisesRegex(ValueError, "expected reviewed"):
                batch_close.capture_snapshot(manifest)
            batch("set-state", *target, "--state", "reviewed")
            with self.assertRaisesRegex(ValueError, "missing rating"):
                batch_close.capture_snapshot(manifest)
            metadata.write_text("reading_status: translated\nrating: {score: 4}\n")
            with self.assertRaisesRegex(ValueError, "must be clean"):
                batch_close.capture_snapshot(manifest)
            git("commit", "-qam", "rate")
            snapshot = batch_close.capture_snapshot(manifest)
            self.assertEqual(snapshot.data["base_sha"], base)
            self.assertNotIn("worktree", snapshot.data)

    def test_manifest_base_must_match_expected_batch_base(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary).resolve()
            data = self.manifest()
            with patch.object(
                batch_manifest,
                "full_sha",
                side_effect=lambda value: value,
            ):
                with self.assertRaisesRegex(
                    ValueError,
                    "manifest base_sha does not match the expected batch base",
                ):
                    batch_manifest.check_manifest(
                        data,
                        root,
                        "codex/sample-batch",
                        expected_base_sha="b" * 40,
                    )


if __name__ == "__main__":
    unittest.main()
