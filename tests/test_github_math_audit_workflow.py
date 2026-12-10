from __future__ import annotations

import re
import unittest
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
MATH_WORKFLOW = Path(".github/workflows/github-math-audit.yml")


class GithubMathAuditWorkflowTests(unittest.TestCase):
    def test_workflow_keeps_minimum_security_invariants(self) -> None:
        text = (REPO_ROOT / MATH_WORKFLOW).read_text(encoding="utf-8")
        self.assertIn("  pull_request:\n", text)
        self.assertNotIn("  pull_request_target:\n", text)
        self.assertNotIn("  push:\n", text)
        self.assertIn("branches: [main]", text)
        self.assertIn("types: [opened, reopened, synchronize]", text)
        self.assertNotIn("ready_for_review", text)
        self.assertIn("permissions:\n  contents: read\n", text)
        self.assertIn("persist-credentials: false", text)
        self.assertNotIn('AUDIT_BASE="HEAD^"', text)
        self.assertIn('AUDIT_UNTRUSTED_DATA: "1"', text)
        self.assertIn('scripts/audit_changed_math.sh "$AUDIT_BASE"', text)
        actions = re.findall(r"uses: (actions/[^@]+)@([0-9a-f]+)", text)
        self.assertTrue(actions)
        self.assertTrue(all(len(revision) == 40 for _action, revision in actions))

    def test_workflow_uses_only_inline_pinned_dependencies(self) -> None:
        text = (REPO_ROOT / MATH_WORKFLOW).read_text(encoding="utf-8")
        self.assertNotIn("--group dev", text)
        self.assertNotIn("cache-dependency-path", text)
        self.assertIn("--only-binary=:all:", text)
        self.assertIn("--no-deps", text)
        for requirement in (
            "pip==26.1.2",
            "markdown-it-py==4.2.0",
            "mdurl==0.1.2",
        ):
            self.assertIn(requirement, text)

    def test_audit_script_enables_unchecked_data_mode(self) -> None:
        text = (REPO_ROOT / "scripts/audit_changed_math.sh").read_text(
            encoding="utf-8"
        )
        self.assertIn("audit_args+=(--unchecked-input)", text)
        self.assertIn('git rev-parse --verify "$base^{commit}"', text)
        self.assertIn('git merge-base "$base" HEAD', text)

    def test_github_audit_profile_contains_only_runtime_inputs(self) -> None:
        text = (REPO_ROOT / "scripts/audit_changed_math.sh").read_text(
            encoding="utf-8"
        )
        for path in (
            "scripts/audit_changed_math.sh",
            "scripts/validate_github_math.py",
            "scripts/verify_math_rendering.py",
        ):
            self.assertIn(f"  {path}\n", text)
        for path in (
            ".github/workflows/github-math-audit.yml",
            ".github/workflows/check.yml",
            "Makefile",
            "docs/portable-math-maintainers.md",
            "docs/translation-policy.md",
            "package-lock.json",
            "package.json",
            "pyproject.toml",
            "scripts/fix_portable_math.py",
            "scripts/render_mathjax.cjs",
        ):
            self.assertNotIn(f"  {path}\n", text)


if __name__ == "__main__":
    unittest.main()
