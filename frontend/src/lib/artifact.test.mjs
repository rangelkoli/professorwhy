import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARTIFACT_HEIGHT_TYPE,
  artifactKind,
  buildHtmlDocument,
  clampArtifactHeight,
  parseSceneCode,
  svgDataUri,
} from "./artifact.ts";

test("artifactKind only accepts the three visual fences", () => {
  assert.equal(artifactKind("scene"), "scene");
  assert.equal(artifactKind("HTML"), "html");
  assert.equal(artifactKind("svg"), "svg");
  assert.equal(artifactKind("python"), null);
  assert.equal(artifactKind("mermaid"), null);
});

test("parseSceneCode accepts a valid scene and rejects broken shapes", () => {
  const scene = { root: { t: "row", kids: [{ t: "node", id: "a", label: "A" }] } };
  assert.deepEqual(parseSceneCode(JSON.stringify(scene)), scene);
  assert.equal(parseSceneCode("{"), null);
  assert.equal(parseSceneCode(JSON.stringify({ root: { t: "unknown" } })), null);
  assert.equal(parseSceneCode(JSON.stringify({ root: { t: "row", kids: "no" } })), null);
  assert.equal(parseSceneCode(JSON.stringify({ root: { t: "row" }, edges: {} })), null);
});

test("buildHtmlDocument wraps fragments with a strict CSP and resize bridge", () => {
  const doc = buildHtmlDocument("<div>hi</div>");
  assert.ok(doc.startsWith("<!doctype html>"));
  assert.ok(doc.includes("default-src 'none'"));
  assert.ok(doc.includes("connect-src 'none'"));
  assert.ok(doc.includes(`type:"${ARTIFACT_HEIGHT_TYPE}"`));
  assert.ok(doc.includes("<div>hi</div>"));
});

test("buildHtmlDocument injects into full documents without duplicating wrappers", () => {
  const doc = buildHtmlDocument(
    "<!doctype html><html><head><style>p{color:red}</style></head><body><p>x</p></body></html>",
  );
  assert.equal((doc.match(/Content-Security-Policy/g) ?? []).length, 1);
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf("p{color:red}"));
  assert.ok(doc.includes(`<p>x</p>${"<script>"}`));
  assert.equal((doc.match(/<\/body>/g) ?? []).length, 1);
});

test("svgDataUri encodes the svg and clamps heights", () => {
  assert.ok(svgDataUri("<svg/>").startsWith("data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E"));
  assert.equal(clampArtifactHeight(50), 120);
  assert.equal(clampArtifactHeight(5000), 900);
  assert.equal(clampArtifactHeight(320), 320);
  assert.equal(clampArtifactHeight(Number.NaN), 280);
});
