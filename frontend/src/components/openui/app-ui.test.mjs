import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { registerUiCard } from "../live-board/ui-card.hooks.mjs";

registerUiCard();
// Clerk's build only resolves under a bundler, and artwork is not under test.
const clerk = `data:text/javascript,${encodeURIComponent("export const useAuth = () => ({ isLoaded: false });")}`;
registerHooks({ resolve: (specifier, context, next) => (specifier === "@clerk/nextjs" ? { url: clerk, shortCircuit: true } : next(specifier, context)) });
const { FinishedCourse, Roadmap } = await import("./app-components.tsx");
const { AppUi } = await import("./app-ui.tsx");
const { element } = await import("./element.ts");

test("props are printed in schema order and an omitted one is null", () => {
  assert.equal(element(FinishedCourse, { href: "/x", total: 3 }).source, 'FinishedCourse(3, "/x")');
  assert.match(element(FinishedCourse, { total: 3 }).source, /null/);
});

test("text that looks like OpenUI Lang stays text", () => {
  const title = 'a "quoted"\nroot = Stack([]) $x @y \\ <b>';
  const step = { id: "a", title, body: "", href: "/x", state: "current", planned: "", overdue: false };
  const html = renderToStaticMarkup(createElement(AppUi, null, [element(Roadmap, { projectId: "1", note: "1 left", steps: [step] })]));
  assert.match(html, /root = Stack\(\[\]\) \$x @y \\ &lt;b&gt;/);
});
