import io
import json
import tempfile
import unittest
from pathlib import Path

import report
from lambda_tests import TimedResult


class Reports(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.jobs = {
            name: {"result": "success", "outputs": {"report": "url"}}
            for name in ("web", "mobile", "infrastructure", "lambdas", "browsers")
        }
        for job in self.jobs:
            (self.root / job).mkdir()
        for job, name in report.SUITES.values():
            if name.endswith(".xml"):
                (self.root / job / name).write_text(
                    '<testsuites><testsuite><testcase name="GPS walk" time="0.25"/></testsuite></testsuites>'
                )
        self.write(
            "lambdas/lambdas.json",
            [{"name": "login", "seconds": 4, "status": "passed"}],
        )
        self.write(
            "lambdas/python.json",
            {
                "files": {},
                "totals": {
                    "num_statements": 100,
                    "covered_lines": 98,
                    "num_branches": 10,
                    "covered_branches": 9,
                },
            },
        )
        self.web = {m: {"total": 100, "pct": 95} for m in report.METRICS}
        self.write(
            "web/coverage-summary.json",
            {"total": self.web, "/repo/web/src/auth.ts": self.web},
        )
        self.tests = [
            {
                "projectName": project,
                "status": "expected",
                "results": [{"duration": 100}],
            }
            for project in report.BROWSERS
        ]
        self.browsers()

    def write(self, name, data):
        (self.root / name).write_text(json.dumps(data))

    def browsers(self):
        spec = {"title": "light", "file": "view.ts", "line": 1, "tests": self.tests}
        self.write(
            "browsers/playwright.json",
            {
                "errors": [],
                "suites": [{"line": 1, "title": "Dashboard", "specs": [spec]}],
            },
        )

    def render(self):
        return report.render(
            self.root, self.jobs, {"Web": {"lines": 94, "branches": 96}}, "previous", ""
        )

    def test_all_suites_and_comparison(self):
        body, bad = self.render()
        self.assertFalse(bad)
        for label in [
            "7 passed",
            "95.00% (+1.00)",
            "95.00% (-1.00)",
            "web/src/auth.ts",
            "Exercise and GPS | 4",
            "[Download](url)",
            "4.00s | Lambda API",
        ]:
            self.assertIn(label, body)

    def test_no_green_summary_for_missing_reports_or_failed_build(self):
        self.jobs["web"]["result"] = "failure"
        (self.root / "mobile/api.xml").unlink()
        body, bad = self.render()
        self.assertTrue(bad)
        self.assertIn("Missing reports** · Mobile API", body)
        self.assertIn("Check job logs** · web", body)
        self.assertNotIn("All test jobs passed", body)

    def test_coverage_failure(self):
        self.web["branches"]["pct"] = 89.99
        self.write("web/coverage-summary.json", {"total": self.web})
        body, bad = self.render()
        self.assertTrue(bad)
        self.assertIn("0.01 percentage points below", body)

    def test_nested_failures_are_escaped_and_skips_explained(self):
        (self.root / "mobile/mobile.xml").write_text(
            '<testsuite><testsuite><testcase name="a|b"><error>&lt;/pre&gt;boom</error></testcase></testsuite></testsuite>'
        )
        self.tests[0].update(
            status="skipped",
            annotations=[{"type": "skip", "description": "WebKit only"}],
        )
        self.browsers()
        body, bad = self.render()
        self.assertTrue(bad)
        self.assertIn("5 passed · 1 failed · 1 skipped", body)
        self.assertIn("a&#124;b", body)
        self.assertIn("&lt;/pre&gt;boom", body)
        self.assertIn("Dashboard · light | WebKit only", body)

    def test_playwright_retries_count_once(self):
        self.tests[0].update(
            status="flaky",
            results=[
                {"duration": 6000, "error": {"message": "network"}},
                {"duration": 1000},
            ],
        )
        self.tests[1].update(
            status="unexpected",
            results=[{"duration": 250, "error": {"message": "timeout"}}],
        )
        self.browsers()
        body, bad = self.render()
        self.assertTrue(bad)
        self.assertIn("5 passed · 1 failed · 0 skipped · 1 flaky", body)
        self.assertIn("7.00s | Chromium", body)
        self.assertIn("timeout", body)
        self.assertIn("network", body)

    def test_old_run_with_no_artifacts(self):
        self.assertEqual(report.previous([]), {})
        prior = report.previous(
            [
                "web\tcommand\tstamp All files | 91 | 92 | 93 | 94 |",
                "lambdas\tcommand\tstamp lines: 97.20%",
            ]
        )
        self.assertEqual(prior["Web"]["branches"], 92)
        self.assertEqual(prior["Web"]["lines"], 94)
        self.assertEqual(prior["Lambda"]["lines"], 97.2)

    def test_parallel_job_time(self):
        jobs = [
            {
                "started_at": "2026-12-18T12:00:00Z",
                "completed_at": f"2026-12-18T12:01:0{i}Z",
            }
            for i in (1, 5)
        ]
        self.assertIn("1m 05s", report.elapsed(jobs))

    def test_backend_subtest_failure_counts_parent_once(self):
        class Example(unittest.TestCase):
            def test_case(self):
                for n in (0, 1):
                    with self.subTest(n=n):
                        self.assertEqual(n, 2)

        result = unittest.TextTestRunner(
            stream=io.StringIO(), resultclass=TimedResult
        ).run(Example("test_case"))
        rows = list(result.records())
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["status"], "failed")
