const ts = require("typescript");

const ALLOWED = new Set(["react", "remotion", "./kit", "./Reel"]);
const BLOCKED_IDS = new Set([
  "require",
  "eval",
  "Function",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "importScripts",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "globalThis",
  "window",
  "document",
  "self",
  "frames",
  "top",
  "parent",
  "opener",
  "global",
  "process",
  "module",
  "exports",
  "Buffer",
  "setTimeout",
  "setInterval",
  "Reflect",
  "Proxy",
  "RTCPeerConnection",
  "navigator",
  "location",
  "Worker",
  "SharedWorker",
  "sendBeacon",
  "constructor",
  "__proto__",
  "prototype",
]);
const BLOCKED_PROPS = new Set(["constructor", "__proto__", "prototype"]);
const BLOCKED_JSX_ATTRS = new Set(["dangerouslySetInnerHTML", "srcDoc"]);
const BLOCKED_JSX_TAGS = new Set(["iframe", "script", "object", "embed"]);

function staticString(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isParenthesizedExpression(node)) {
    return staticString(node.expression);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(node.left);
    const right = staticString(node.right);
    if (left !== null && right !== null) return left + right;
  }
  return null;
}

function isNonComputedKey(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) {
    return parent.name === node;
  }
  if (ts.isJsxAttribute(parent) || ts.isTypeReferenceNode(parent)) {
    return parent.name === node || parent.typeName === node;
  }
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return !BLOCKED_IDS.has(node.text) && !BLOCKED_PROPS.has(node.text);
  }
  return false;
}

module.exports = function guardLoader(source) {
  if (source.includes("@jsx")) throw new Error("blocked jsx pragma");
  const isReel = typeof this.resourcePath === "string" && this.resourcePath.endsWith("Reel.tsx");
  const file = ts.createSourceFile("reel.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const check = (specifier, node) => {
    if (!ALLOWED.has(specifier)) {
      throw new Error(`blocked import: ${specifier} (${node.getStart(file)})`);
    }
  };
  let hasReel = false;
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec)) check(spec.text, node);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        throw new Error("blocked dynamic import()");
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      throw new Error("blocked import =");
    } else if (ts.isJsxAttribute(node) && BLOCKED_JSX_ATTRS.has(node.name.text)) {
      throw new Error(`blocked jsx attribute: ${node.name.text}`);
    } else if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName) &&
      BLOCKED_JSX_TAGS.has(node.tagName.text)
    ) {
      throw new Error(`blocked jsx tag: ${node.tagName.text}`);
    } else if (ts.isBindingElement(node) && node.propertyName) {
      const prop = node.propertyName;
      const name = ts.isIdentifier(prop)
        ? prop.text
        : ts.isStringLiteral(prop) || ts.isNoSubstitutionTemplateLiteral(prop)
          ? prop.text
          : ts.isComputedPropertyName(prop)
            ? staticString(prop.expression)
            : null;
      if (name !== null && (BLOCKED_PROPS.has(name) || BLOCKED_IDS.has(name))) {
        throw new Error(`blocked destructured property: ${name}`);
      }
    } else if (ts.isElementAccessExpression(node)) {
      const name = staticString(node.argumentExpression);
      if (name !== null && (BLOCKED_PROPS.has(name) || BLOCKED_IDS.has(name))) {
        throw new Error(`blocked element access: ${name}`);
      }
    } else if (
      ts.isIdentifier(node) &&
      (BLOCKED_IDS.has(node.text) || /^__(non_)?webpack_/.test(node.text)) &&
      !isNonComputedKey(node)
    ) {
      throw new Error(`blocked identifier: ${node.text}`);
    } else if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      throw new Error("blocked import.meta");
    }
    if (
      ts.isVariableStatement(node) &&
      node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === "Reel") hasReel = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (isReel && !hasReel) throw new Error("must export const Reel");
  return source;
};
