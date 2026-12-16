"""Median page-load metrics for routes served by `next start`.

Usage: python scripts/page-perf.py http://localhost:3100 out.json [runs]
Chromium, 4x CPU throttle, cold cache per run.
"""

import json
import statistics
import sys

from playwright.sync_api import sync_playwright

ROUTES = ["/", "/sign-in", "/qa/lesson", "/qa/scenes", "/qa/graphs"]

OBSERVE = """
window.__lcp = 0; window.__tbt = 0;
new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime }).observe({type: 'largest-contentful-paint', buffered: true});
new PerformanceObserver(l => { for (const e of l.getEntries()) window.__tbt += Math.max(0, e.duration - 50) }).observe({type: 'longtask', buffered: true});
"""

READ = """() => {
  const nav = performance.getEntriesByType('navigation')[0];
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  const js = performance.getEntriesByType('resource').filter(r => r.name.endsWith('.js'))
    .reduce((s, r) => s + (r.transferSize || r.encodedBodySize), 0);
  return {fcp: fcp ? fcp.startTime : null, lcp: window.__lcp, tbt: window.__tbt,
          dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, jsKB: js / 1024};
}"""


def measure(browser, url):
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    cdp = context.new_cdp_session(page)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    page.add_init_script(OBSERVE)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(2500)
    result = page.evaluate(READ)
    context.close()
    return result


def main():
    base, out = sys.argv[1], sys.argv[2]
    runs = int(sys.argv[3]) if len(sys.argv) > 3 else 5
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for route in ROUTES:
            measure(browser, base + route)
            samples = [measure(browser, base + route) for _ in range(runs)]
            report[route] = {
                key: round(statistics.median(s[key] for s in samples if s[key] is not None), 1)
                for key in samples[0]
            }
            print(route, report[route], flush=True)
        browser.close()
    with open(out, "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
