"""Run after coverage run. Check each metric independently, without rounding."""

import json
from pathlib import Path

from coverage import Coverage

cov = Coverage()
cov.load()
cov.report()
Path("coverage").mkdir(exist_ok=True)
cov.json_report(outfile="coverage/python.json")

minimum = cov.get_option("report:fail_under")
totals = json.loads(Path("coverage/python.json").read_text())["totals"]
for metric, total in [("lines", "num_statements"), ("branches", "num_branches")]:
    percent = 100 * totals["covered_" + metric] / totals[total]
    print(f"{metric}: {percent:.2f}%")
    if percent < minimum:
        raise SystemExit(f"Backend {metric} coverage must be at least {minimum:g}%")
