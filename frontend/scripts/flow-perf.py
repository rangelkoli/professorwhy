"""Signed-in user flows, timed from navigation start to the moment the user sees the thing.

Usage: python scripts/flow-perf.py BASE[,BASE...] STATE.json PROJECT TOPIC NEXT_TOPIC out.json [runs]
STATE is a Playwright storage state for a signed-in session. Cold browser cache per run. Several bases
are measured interleaved, sample by sample, so drift in the network or the API hits each one alike.
A kept-open tab refreshes the Clerk session so no sample pays for a sign-in handshake.
"""

import json
import statistics
import sys
import time

from playwright.sync_api import sync_playwright

bases, state, project, topic, following, out = sys.argv[1:7]
bases = bases.split(",")
runs = int(sys.argv[7]) if len(sys.argv) > 7 else 5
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


def cases(base):
    lesson_url = f"{base}/dashboard/projects/{project}?topic={topic}"
    roadmap_url = f"{base}/dashboard/projects/{project}"
    return {
        "dashboard: project cards": lambda page: timed(page, f"{base}/dashboard", ["text=Your projects"]),
        "roadmap: topics drawn": lambda page: timed(page, roadmap_url, ["text=Open whiteboard"]),
        "lesson: first card": lambda page: timed(page, lesson_url, [".react-flow__node"]),
        "roadmap -> lesson click": lambda page: click_through(page, roadmap_url, "text=Open whiteboard", topic),
        "lesson -> next lesson click": lambda page: click_through(page, lesson_url, LESSON, following),
    }


def main():
    report = {base: {} for base in bases}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        keeper = browser.new_context(storage_state=state)
        keeper.new_page().goto(f"{bases[0]}/dashboard", wait_until="load")

        def fresh():
            context = browser.new_context(storage_state=keeper.storage_state(), viewport={"width": 1440, "height": 900})
            return context, context.new_page()

        for name in cases(bases[0]):
            samples = {base: [] for base in bases}
            for i in range(runs + 1):
                # Alternate which build goes first, so neither always runs right after the other warmed the API.
                order = bases if i % 2 == 0 else bases[::-1]
                for base in order:
                    context, page = fresh()
                    try:
                        ms = cases(base)[name](page)
                        if i:
                            samples[base].append(ms)
                    except Exception as exc:
                        print(base, name, "FAILED", str(exc).splitlines()[0][:160], flush=True)
                    finally:
                        context.close()
            for base, taken in samples.items():
                if taken:
                    report[base][name] = {
                        "p50_ms": round(statistics.median(taken)),
                        "min_ms": round(min(taken)),
                        "max_ms": round(max(taken)),
                    }
                    print(base, name, report[base][name], flush=True)
        browser.close()
    with open(out, "w") as f:
        json.dump(report, f, indent=2)


main()
