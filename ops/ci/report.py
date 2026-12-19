"""Build one GitHub job summary from the five test jobs. No runner dependencies."""

import html
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

SUITES = {
    "Web PWA": ("web", "web.xml"),
    "Lambda API": ("lambdas", "lambdas.json"),
    "Infrastructure": ("infrastructure", "infrastructure.xml"),
    "Mobile": ("mobile", "mobile.xml"),
    "Mobile API": ("mobile", "api.xml"),
}
BROWSERS = {"chromium": "Chromium", "webkit-mobile": "iPhone WebKit"}
METRICS = ("lines", "branches", "functions", "statements")
FEATURES = {
    "XState workflows": r"flows\.test|workflow(paths|races)|reliabilitypaths|xstate",
    "Offline and sync": r"offline|sync queue|checkpoint",
    "Exercise and GPS": r"walk|exercise|gps|activity|split|pace",
    "Sign-in and access": r"auth|sign.in|login|test_sessions|token|cognito|permission",
    "Reminders and health": r"reminder|schedule|push|health|care|vet|medication",
    "Photos and gallery": r"photo|gallery|album|carousel|original|thumbnail|prepare|image|restore-ui|watchtile",
    "Memories and video": r"milestone|memor|video|story|movie|playback|presentation",
    "Backup and export": r"restore_drill|backup|export|csv|archive",
    "Weight and charts": r"weigh|reading|chart|trend|insights|editor|paired",
    "Profiles and family": r"pet|profile|family|timeline",
    "PWA and appearance": r"install|worker|theme|appearance|updates|shell|dashboard",
}


@dataclass
class Case:
    suite: str
    name: str
    seconds: float
    status: str
    detail: str = ""
    source: str = ""

    def feature(self):
        for text in (self.source, self.name):
            for label, pattern in FEATURES.items():
                if re.search(pattern, text, re.IGNORECASE):
                    return label
        if self.suite == "Infrastructure":
            return "Infrastructure"
        if (
            self.suite == "Lambda API"
            or "client.test" in self.source
            or "api.test" in self.source
        ):
            return "API and storage"
        return "App and shared utilities"


def junit(path, suite):
    for node in ET.parse(path).iter("testcase"):
        status, detail = "passed", ""
        for child in node:
            if child.tag in ("error", "failure", "skipped"):
                status = "skipped" if child.tag == "skipped" else "failed"
                detail = child.text or child.get("message", "")
                break
        yield Case(
            suite,
            node.get("name", ""),
            float(node.get("time") or 0),
            status,
            detail,
            node.get("file") or node.get("classname", ""),
        )


def browser_cases(suites, prefix=""):
    for group in suites:
        label = prefix + group["title"] + " · " if group.get("line") else prefix
        yield from browser_cases(group.get("suites", []), label)
        for spec in group.get("specs", []):
            for test in spec["tests"]:
                suite = BROWSERS[test["projectName"]]
                results = test["results"]
                status = {"expected": "passed", "unexpected": "failed"}.get(
                    test["status"], test["status"]
                )
                detail = next(
                    (
                        r["error"].get("message", "")
                        for r in reversed(results)
                        if r.get("error")
                    ),
                    "",
                )
                if status == "skipped":
                    detail = next(
                        (
                            a.get("description")
                            for a in test["annotations"]
                            if a["type"] in ("skip", "fixme") and a.get("description")
                        ),
                        "",
                    )
                yield Case(
                    suite,
                    label + spec["title"],
                    sum(r["duration"] for r in results) / 1000,
                    status,
                    detail,
                    f"{spec['file']}#{spec['line']}",
                )


def load(root):
    cases, problems = [], []
    for suite, (job, file) in SUITES.items():
        path = root / job / file
        if not path.exists():
            continue
        if job == "lambdas":
            cases.extend(Case(suite, **test) for test in json.loads(path.read_text()))
        else:
            cases.extend(junit(path, suite))
    path = root / "browsers/playwright.json"
    if path.exists():
        data = json.loads(path.read_text())
        cases.extend(browser_cases(data["suites"]))
        problems.extend(
            error.get("message", "Browser runner error") for error in data["errors"]
        )
    return cases, problems


def coverage(root):
    summary, files = {}, {}
    web = root / "web/coverage-summary.json"
    if web.exists():
        for path, metrics in json.loads(web.read_text()).items():
            scores = {m: metrics[m]["pct"] for m in METRICS if metrics[m]["total"]}
            if path == "total":
                summary["Web"] = scores
            else:
                files["web/" + path.split("/web/")[-1]] = scores
    backend = root / "lambdas/python.json"
    if backend.exists():
        data = json.loads(backend.read_text())

        def rates(row):
            return {
                m: round(100 * row["covered_" + m] / row["num_" + denom], 2)
                for m, denom in [("lines", "statements"), ("branches", "branches")]
                if row["num_" + denom]
            }

        summary["Lambda"] = rates(data["totals"])
        files.update(
            {path: rates(row["summary"]) for path, row in data["files"].items()}
        )
    return summary, files


def previous(lines):
    """Use the stable totals printed by Vitest and tests/check_coverage.py."""
    scores = defaultdict(dict)
    for line in lines:
        line = re.sub(r"\x1b\[[0-9;]*m", "", line)
        if line.startswith("web\t") and "All files" in line:
            values = re.findall(r"\|\s*(\d+(?:\.\d+)?)\s*(?=\|)", line)
            if len(values) == 4:
                scores["Web"] = dict(
                    zip(
                        ("statements", "branches", "functions", "lines"),
                        map(float, values),
                    )
                )
        if line.startswith("lambdas\t"):
            match = re.search(r" (lines|branches): ([\d.]+)%\s*$", line)
            if match:
                scores["Lambda"][match[1]] = float(match[2])
    return scores


def clean(value, limit=145):
    value = re.sub(r"\x1b\[[0-9;]*m", "", value)
    text = " ".join(value.split())[:limit]
    return (
        html.escape(text)
        .replace("|", "&#124;")
        .replace("`", "&#96;")
        .replace("[", "&#91;")
    )


def score(number, prior=None):
    if number is None:
        return "—"
    delta = (
        ""
        if prior is None
        else (" (=)" if prior == number else f" ({number - prior:+.2f})")
    )
    return f"{number:.2f}%{delta}"


def counts(cases):
    c = Counter(t.status for t in cases)
    return [c[k] for k in ("passed", "failed", "skipped", "flaky")]


def table(header, rows):
    lines = [header, ["---"] * len(header), *rows]
    return "\n".join("| " + " | ".join(map(str, row)) + " |" for row in lines)


def render(root, needs, baseline, link, timing):
    tests, problems = load(root)
    coverage_scores, files = coverage(root)
    missing = []
    suites = {k: v[0] for k, v in SUITES.items()} | {
        s: "browsers" for s in BROWSERS.values()
    }
    rows = []
    for suite, job in suites.items():
        selected = [t for t in tests if t.suite == suite]
        result = needs[job]["result"]
        if not selected:
            missing.append(suite)
        url = needs[job].get("outputs", {}).get("report")
        download = f"[Download]({url})" if url else "—"
        rows.append(
            [suite, result, *(counts(selected) if selected else ["—"] * 4), download]
        )
    passed, failed, skipped, flaky = counts(tests)
    issues = [k for k, v in needs.items() if v["result"] != "success"]
    for name, required in [("Web", METRICS), ("Lambda", ("lines", "branches"))]:
        if not set(required).issubset(coverage_scores.get(name, {})):
            missing.append(name + " coverage")
    low = any(
        value < 90 for suite in coverage_scores.values() for value in suite.values()
    )
    bad = bool(failed or missing or issues or problems or low)
    title = "Needs attention" if bad else "All test jobs passed"
    parts = [
        f"## Scooby tests · {title}",
        f"**{passed} passed · {failed} failed · {skipped} skipped · {flaky} flaky**"
        + timing,
    ]
    if missing:
        parts.append(
            "**Missing reports** · " + ", ".join(missing) + ". Totals are incomplete."
        )
    if issues:
        parts.append(
            "**Check job logs** · "
            + ", ".join(issues)
            + ". A build or coverage check can fail even when tests pass."
        )
    parts.append(
        table(
            ["Suite", "Job", "Passed", "Failed", "Skipped", "Flaky", "Artifact"], rows
        )
    )
    problems += [
        f"{t.suite} · {t.source} · {t.name}\n{t.detail}"
        for t in tests
        if t.status in ("failed", "flaky")
    ]
    if problems:
        parts.append("### Failures and retries")
        for issue in problems[:10]:
            title = clean(issue.splitlines()[0] if issue else "Runner error")
            detail = html.escape(re.sub(r"\x1b\[[0-9;]*m", "", issue)[:1800])
            parts.append(
                f"<details><summary>{title}</summary>\n\n<pre>{detail}</pre>\n\n</details>"
            )
    if skipped:
        parts.append("### Skipped tests")
        parts.append(
            table(
                ["Suite", "Test", "Reason"],
                [
                    (t.suite, clean(t.name), clean(t.detail or "No reason supplied"))
                    for t in tests
                    if t.status == "skipped"
                ][:20],
            )
        )
    parts.append("### Coverage")
    if baseline:
        parts.append(
            f"Changes in percentage points since the [previous successful main push]({link}). The minimum is 90% per measured metric."
        )
    else:
        parts.append(
            "No previous coverage available. The minimum is 90% per measured metric."
        )
    parts.append(
        table(
            ["Suite", *(m.title() for m in METRICS)],
            [
                [
                    suite,
                    *(
                        score(values.get(m), baseline.get(suite, {}).get(m))
                        for m in METRICS
                    ),
                ]
                for suite, values in coverage_scores.items()
            ],
        )
    )
    for suite, values in coverage_scores.items():
        for metric, value in values.items():
            if value < 91:
                parts.append(
                    f"**{suite} {metric}** · {abs(value - 90):.2f} percentage points {'below' if value < 90 else 'above'} the minimum."
                    if value != 90
                    else f"**{suite} {metric}** · Exactly at the minimum."
                )
    parts.append("#### Lowest coverage by file")
    ordered = sorted(
        (p for p in files if files[p]),
        key=lambda p: (min(files[p].get(m, 100) for m in ("lines", "branches")), p),
    )
    parts.append(
        table(
            ["File", "Lines", "Branches"],
            [
                (
                    clean(p),
                    score(files[p].get("lines")),
                    score(files[p].get("branches")),
                )
                for p in ordered[:6]
            ],
        )
    )
    parts.append("### Results by feature")
    parts.append("Grouped by test file and name. Each browser counts separately.")
    groups = defaultdict(list)
    for t in tests:
        groups[t.feature()].append(t)
    parts.append(
        table(
            ["Feature", "Passed", "Failed", "Skipped", "Flaky"],
            [
                [label, *counts(group)]
                for label, group in sorted(
                    groups.items(), key=lambda item: -len(item[1])
                )
            ],
        )
    )
    parts.append("### Slowest tests")
    parts.append(
        table(
            ["Time", "Suite", "Test"],
            [
                (f"{t.seconds:.2f}s", t.suite, clean(t.name))
                for t in sorted(tests, key=lambda t: -t.seconds)[:8]
            ],
        )
    )
    parts.append(
        "Extract the web, Lambda or browser artifact and open <code>html/index.html</code>. The browser report includes screenshots and traces for failures."
    )
    return "\n\n".join(parts) + "\n", bad


def elapsed(jobs):
    # Jobs run in parallel. Measure the window, not the sum of job durations.
    finished = [
        job for job in jobs if job.get("started_at") and job.get("completed_at")
    ]
    if not finished:
        return ""
    span = max(datetime.fromisoformat(j["completed_at"]) for j in finished) - min(
        datetime.fromisoformat(j["started_at"]) for j in finished
    )
    minutes, seconds = divmod(int(span.total_seconds()), 60)
    return f" · Test jobs took {minutes}m {seconds:02d}s"


if __name__ == "__main__":
    root = Path("ci-reports")
    needs = json.loads(os.environ["TEST_JOBS"])
    prior = Path("ci-previous")
    baseline = {}
    if (prior / "coverage.json").exists():
        baseline = json.loads((prior / "coverage.json").read_text())
    elif (prior / "legacy.txt").exists():
        baseline = previous((prior / "legacy.txt").read_text().splitlines())
    jobs = Path("ci-jobs.json")
    timing = (
        elapsed(json.loads(jobs.read_text()))
        if jobs.exists() and jobs.stat().st_size
        else ""
    )
    text, bad = render(root, needs, baseline, os.getenv("BASELINE_URL", ""), timing)
    out = Path("ci-summary")
    out.mkdir(exist_ok=True)
    (out / "README.md").write_text(text)
    (out / "coverage.json").write_text(json.dumps(coverage(root)[0]))
    with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as summary:
        summary.write(text)
    sys.exit(int(bad))
