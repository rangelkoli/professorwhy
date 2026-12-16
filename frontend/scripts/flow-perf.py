"""Signed-in user flows, timed from navigation start to the moment the user sees the thing.

Usage: python scripts/flow-perf.py BASE STATE.json PROJECT TOPIC NEXT_TOPIC out.json [runs]
STATE is a Playwright storage state for a signed-in session. Cold browser cache per run.
"""

import json
import statistics
import sys
import time

from playwright.sync_api import sync_playwright

base, state, project, topic, following, out = sys.argv[1:7]
runs = int(sys.argv[7]) if len(sys.argv) > 7 else 5
lesson_url = f"{base}/dashboard/projects/{project}?topic={topic}"

FLOWS = {
    "dashboard: project cards": (f"{base}/dashboard", ["text=Your projects"]),
    "roadmap: topics drawn": (f"{base}/dashboard/projects/{project}", ["text=Open whiteboard"]),
    "lesson: first card": (lesson_url, [".react-flow__node"]),
}
LESSON = '[aria-label="Lesson text"] li'


def timed(page, url, selectors):
    start = time.perf_counter()
    page.goto(url, wait_until="commit")
    for selector in selectors:
        page.locator(selector).first.wait_for(state="visible", timeout=30000)
    return (time.perf_counter() - start) * 1000


def click_through(page, url, ready, target):
    page.goto(url, wait_until="load")
    page.locator(ready).first.wait_for(state="attached", timeout=30000)
    page.wait_for_timeout(2000)
    page.evaluate("document.querySelectorAll('.react-flow__node').forEach(n => n.dataset.old = '1')")
    start = time.perf_counter()
    page.locator(f'a[href$="topic={target}"]').first.click()
    page.wait_for_url(f"**topic={target}", timeout=30000, wait_until="commit")
    page.locator(".react-flow__node:not([data-old])").first.wait_for(state="visible", timeout=30000)
    return (time.perf_counter() - start) * 1000


def main():
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()

        def fresh():
            context = browser.new_context(storage_state=state, viewport={"width": 1440, "height": 900})
            return context, context.new_page()

        cases = {name: (lambda page, u=url, s=sel: timed(page, u, s)) for name, (url, sel) in FLOWS.items()}
        cases["roadmap -> lesson click"] = lambda page: click_through(
            page, f"{base}/dashboard/projects/{project}", "text=Open whiteboard", topic
        )
        cases["lesson -> next lesson click"] = lambda page: click_through(page, lesson_url, LESSON, following)
        for name, run in cases.items():
            samples = []
            for i in range(runs + 1):
                context, page = fresh()
                try:
                    ms = run(page)
                    if i:
                        samples.append(ms)
                except Exception as exc:
                    print(name, "FAILED", str(exc).splitlines()[0][:160], flush=True)
                finally:
                    context.close()
            if samples:
                report[name] = {
                    "p50_ms": round(statistics.median(samples)),
                    "min_ms": round(min(samples)),
                    "max_ms": round(max(samples)),
                }
                print(name, report[name], flush=True)
        browser.close()
    with open(out, "w") as f:
        json.dump(report, f, indent=2)


main()
