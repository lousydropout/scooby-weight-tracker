"""Run the same unittest discovery as local verification, with CI timings."""

import json
import time
import unittest
from pathlib import Path


class TimedResult(unittest.TextTestResult):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.cases = {}

    def startTest(self, test):
        super().startTest(test)
        self.started = time.monotonic()

    def stopTest(self, test):
        self.cases[test] = time.monotonic() - self.started
        super().stopTest(test)

    def records(self):
        problems = {}
        for test, reason in self.skipped:
            problems[getattr(test, "test_case", test)] = ("skipped", reason)
        for test in self.unexpectedSuccesses:
            problems[test] = ("failed", "Unexpected success")
        for test, error in self.errors + self.failures:
            problems[getattr(test, "test_case", test)] = ("failed", error)
        # Class setup errors may occur before startTest.
        for test in self.cases.keys() | problems.keys():
            status, detail = problems.get(test, ("passed", ""))
            yield {
                "name": test.id(),
                "seconds": self.cases.get(test, 0),
                "status": status,
                "detail": detail,
            }


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.discover("tests")
    result = unittest.TextTestRunner(verbosity=2, resultclass=TimedResult).run(suite)
    Path("ci-results").mkdir(exist_ok=True)
    Path("ci-results/lambdas.json").write_text(json.dumps(list(result.records())))
    raise SystemExit(not result.wasSuccessful() or not result.testsRun)
