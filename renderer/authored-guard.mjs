import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const directory = dirname(fileURLToPath(new URL("./explainer/kit.tsx", import.meta.url)));
const authoredPath = join(directory, "__authored_validation__.tsx");
const contractPath = join(directory, "__authored_contract__.ts");
const MAX_LENGTH = 60_000;
const words = (text) => new Set(text.split(/\s+/));
const imports = new Map([
  ["remotion", words("useCurrentFrame interpolate Easing spring useVideoConfig")],
  ["./kit", words("W H font ink progress Board Canvas Box Oval Line Arrow Path Label")],
  ["./timing", words("SceneProps")],
]);
const safeGlobals = words("Math Array String Number Boolean Object parseInt parseFloat isNaN isFinite Infinity NaN undefined");
const unsafeGlobals = words(`require eval Function fetch XMLHttpRequest WebSocket EventSource importScripts localStorage sessionStorage indexedDB
  globalThis window document self frames top parent opener global process module exports Buffer setTimeout setInterval
  Reflect Proxy RTCPeerConnection navigator location Worker SharedWorker sendBeacon`);
const objectMethods = words("keys values entries is");
const finiteMath = words("abs acos acosh asin asinh atan atan2 atanh cbrt ceil clz32 cos cosh exp expm1 floor fround hypot imul log log10 log1p log2 max min pow round sign sin sinh sqrt tan tanh trunc E LN10 LN2 LOG10E LOG2E PI SQRT1_2 SQRT2");
const dangerousMethods = words("repeat padStart padEnd fill copyWithin sort reverse splice push pop shift unshift match matchAll search");
const forbiddenKeys = words("constructor prototype __proto__ __defineGetter__ __defineSetter__ __lookupGetter__ __lookupSetter__ caller callee arguments $$typeof");
const reserved = (name) => forbiddenKeys.has(name) || /^__(?:non_)?webpack_|^webpackNonce$/.test(name);
const svgAndHtml = words(`svg g defs symbol title desc a rect circle ellipse path line polyline polygon text tspan
  linearGradient radialGradient stop pattern clipPath mask marker filter feGaussianBlur feOffset feColorMatrix
  feBlend feComposite feMerge feMergeNode feFlood div span p strong em b i br` .trim());
const drawingAttributes = words(`key id className role children style width height viewBox preserveAspectRatio xmlns
  x y x1 x2 y1 y2 xlinkTitle cx cy r rx ry fx fy fr dx dy d points pathLength transform transformOrigin
  opacity fill fillRule fillOpacity stroke strokeWidth strokeOpacity strokeLinecap strokeLinejoin strokeDasharray
  strokeDashoffset strokeMiterlimit vectorEffect clipRule clipPath mask filter markerStart markerMid markerEnd
  stopColor stopOpacity offset gradientUnits gradientTransform spreadMethod patternUnits patternContentUnits
  patternTransform clipPathUnits maskUnits maskContentUnits markerWidth markerHeight markerUnits refX refY orient
  textAnchor dominantBaseline alignmentBaseline baselineShift fontFamily fontSize fontWeight fontStyle
  letterSpacing wordSpacing textLength lengthAdjust paintOrder visibility display shapeRendering textRendering
  filterUnits primitiveUnits in in2 result stdDeviation colorInterpolationFilters floodColor floodOpacity
  type values mode operator k1 k2 k3 k4` .trim());
const paintAttributes = words("fill stroke color stopColor floodColor");
const fragmentAttributes = words("clipPath mask filter markerStart markerMid markerEnd");
const styleProperties = words(`position inset top right bottom left width height minWidth maxWidth minHeight maxHeight
  margin marginTop marginRight marginBottom marginLeft padding paddingTop paddingRight paddingBottom paddingLeft
  display flex flexDirection flexWrap flexGrow flexShrink flexBasis alignItems alignSelf justifyContent gap
  rowGap columnGap gridTemplateColumns gridTemplateRows gridColumn gridRow boxSizing overflow overflowX overflowY
  transform transformOrigin transformBox clipPath opacity zIndex visibility border borderWidth borderStyle borderRadius
  borderColor background backgroundColor color outline outlineColor outlineWidth outlineStyle boxShadow
  fontFamily fontSize fontWeight fontStyle lineHeight letterSpacing textAlign textDecoration textTransform
  textShadow whiteSpace wordBreak fill stroke strokeWidth strokeDasharray strokeDashoffset strokeLinecap
  strokeLinejoin strokeOpacity fillOpacity paintOrder pointerEvents` .trim());
const stylePaint = new Set([...paintAttributes, "background", "backgroundColor", "borderColor", "outlineColor"]);
const styleFragments = words("clipPath mask filter");
const forbiddenAttribute = /^(?:on|ref$|dangerouslysetinnerhtml$|src|href$|xlinkhref$|action$|formaction$|ping$|poster$|is$)/i;
const directives = /@(?:jsx\w*|ts-(?:ignore|expect-error|nocheck|check)|import|reference)\b|<\s*(?:reference|amd-module|amd-dependency)\b|\b(?:webpack\w+|vite-ignore)\s*:|[#@]\s*source(?:Mapping)?URL\s*=/i;

function fail(file, node, message) {
  if (!node) throw new Error(`Authored code: ${message}.`);
  const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
  throw new Error(`Authored code ${line + 1}:${character + 1}: ${message}.`);
}

function reportDiagnostic(file, diagnostic) {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
  if (diagnostic.file === file && diagnostic.start !== undefined) {
    const { line, character } = file.getLineAndCharacterOfPosition(diagnostic.start);
    throw new Error(`Authored code ${line + 1}:${character + 1}: ${message.slice(0, 360)}`);
  }
  fail(file, null, diagnostic.file?.fileName === contractPath
    ? `each scene must accept SceneProps and return React content. ${message.slice(0, 240)}`
    : `${message.slice(0, 360)}.`);
}

function unwrap(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) || ts.isAsExpression(node) ||
    ts.isNonNullExpression(node))) {
    node = node.expression;
  }
  return node;
}

function literalKey(node) {
  return node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) ? node.text : null;
}

function componentDeclaration(declaration) {
  if (!declaration) return false;
  if (ts.isFunctionDeclaration(declaration)) return !!declaration.body;
  if (!ts.isVariableDeclaration(declaration) || !(declaration.parent.flags & ts.NodeFlags.Const)) return false;
  const initializer = unwrap(declaration.initializer);
  return initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer));
}

function valueSymbol(checker, node) {
  return ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
}

function ownDeclaration(checker, file, node) {
  const declaration = valueSymbol(checker, node)?.valueDeclaration;
  return declaration?.getSourceFile() === file ? declaration : undefined;
}

function validateImport(file, statement) {
  const { moduleSpecifier, importClause: clause, attributes } = statement;
  const module = ts.isStringLiteral(moduleSpecifier) ? moduleSpecifier.text : "";
  if (attributes || !clause) fail(file, statement, "use an approved import without attributes or side effects");
  if (module === "react") {
    if (clause.isTypeOnly || clause.name?.text !== "React" || clause.namedBindings) {
      fail(file, statement, 'use `import React from "react"`');
    }
    return;
  }
  const names = imports.get(module);
  if (!names) fail(file, moduleSpecifier, `import ${JSON.stringify(module.slice(0, 80))} is not allowed`);
  const bindings = clause.namedBindings;
  if (clause.name || clause.isTypeOnly !== (module === "./timing") || !bindings ||
      !ts.isNamedImports(bindings) || bindings.elements.length === 0) {
    fail(file, statement, module === "./timing"
      ? 'use `import type { SceneProps } from "./timing"`'
      : `use named imports from ${JSON.stringify(module)}`);
  }
  for (const specifier of bindings.elements) {
    const name = (specifier.propertyName ?? specifier.name).text;
    if (specifier.isTypeOnly || specifier.propertyName || !names.has(name)) fail(file, specifier, `${specifier.name.text} is not an approved import from ${module}`);
  }
}

function checkSyntax(file, sceneCount) {
  let scenes;
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) {
      validateImport(file, statement);
      continue;
    }
    if (statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      const declarations = ts.isVariableStatement(statement) ? statement.declarationList : null;
      const declaration = declarations?.declarations[0];
      if (scenes || !(declarations?.flags & ts.NodeFlags.Const) || declarations.declarations.length !== 1 ||
          !ts.isIdentifier(declaration.name) || declaration.name.text !== "scenes") {
        fail(file, statement, "the only export must be `export const scenes = [Scene1, ...]`");
      }
      scenes = unwrap(declaration.initializer);
      if (!scenes || !ts.isArrayLiteralExpression(scenes)) fail(file, declaration, "scenes must be an array literal");
      continue;
    }
    if (!ts.isVariableStatement(statement) && !ts.isFunctionDeclaration(statement) &&
        !ts.isTypeAliasDeclaration(statement) && !ts.isInterfaceDeclaration(statement) && !ts.isEmptyStatement(statement)) {
      fail(file, statement, "only imports, local declarations, and the scenes export are allowed at module scope");
    }
  }
  if (!scenes) fail(file, null, "export `const scenes = [Scene1, ...]`");
  if (scenes.elements.length !== sceneCount) {
    fail(file, scenes, `expected ${sceneCount} scene components, found ${scenes.elements.length}`);
  }
  for (const [index, element] of scenes.elements.entries()) {
    const expected = `Scene${index + 1}`;
    if (!ts.isIdentifier(element) || element.text !== expected) fail(file, element, `scene ${index + 1} must be ${expected}`);
  }
  function visit(node) {
    if (ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node) || ts.isExportDeclaration(node) ||
        ts.isExportAssignment(node) || ts.isMetaProperty(node) || node.kind === ts.SyntaxKind.ImportKeyword) {
      fail(file, node, "dynamic imports, import types, meta properties, and re-exports are not allowed");
    }
    if (ts.isDecorator(node) || ts.isModuleDeclaration(node) || ts.isClassLike(node) || ts.isNewExpression(node) ||
        ts.isWithStatement(node) || ts.isTaggedTemplateExpression(node) || node.kind === ts.SyntaxKind.ThisKeyword ||
        node.kind === ts.SyntaxKind.DeclareKeyword || node.kind === ts.SyntaxKind.AnyKeyword) {
      fail(file, node, `${ts.SyntaxKind[node.kind]} is not allowed; use plain typed drawing helpers`);
    }
    if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) ||
        ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      fail(file, node, "loops are not allowed; use array helpers over finite data");
    }
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      fail(file, node, "regular expressions are not allowed; use plain string helpers");
    }
    if (ts.isTryStatement(node) || ts.isDeleteExpression(node) || ts.isLabeledStatement(node) ||
        ts.isThrowStatement(node) || ts.isDebuggerStatement(node)) {
      fail(file, node, "exception handling, labels, delete, throw, and debugger are not allowed in scenes");
    }
    if (ts.isAssignmentExpression(node) || (ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstCompoundAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.QuestionQuestionEqualsToken) ||
        ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
         (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken))) {
      fail(file, node, "mutation is not allowed; compute values with const helpers");
    }
    if (ts.isVariableDeclarationList(node) && !(node.flags & ts.NodeFlags.Const)) {
      fail(file, node, "use const for every local value");
    }
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) &&
        node.initializer && ts.isIdentifier(node.initializer)) {
      fail(file, node, "destructure call results or use explicit object properties");
    }
    if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && !(ts.isTypeReferenceNode(node.type) &&
        ts.isIdentifier(node.type.typeName) && node.type.typeName.text === "const")) {
      fail(file, node, "use a type annotation or `satisfies` instead of a type assertion");
    }
    if (ts.isJsxSpreadAttribute(node) || ts.isSpreadAssignment(node) || ts.isComputedPropertyName(node) ||
        ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) {
      fail(file, node, "use explicit property names and JSX attributes; object and JSX spreads are not allowed");
    }
    if (ts.isIdentifier(node) && reserved(node.text) || node.parent?.name === node && reserved(literalKey(node) ?? "")) {
      fail(file, node, `property or identifier ${literalKey(node)} is not allowed`);
    }
    if (ts.isBindingElement(node) && reserved(literalKey(node.propertyName) ?? "")) {
      fail(file, node, `property ${literalKey(node.propertyName)} is not allowed`);
    }
    if (ts.isElementAccessExpression(node)) {
      const key = unwrap(node.argumentExpression);
      if (!(ts.isStringLiteralLike(key) && !reserved(key.text)) && !ts.isNumericLiteral(key) &&
          !(ts.isPrefixUnaryExpression(key) && (key.operator === ts.SyntaxKind.PlusToken || key.operator === ts.SyntaxKind.MinusToken))) {
        fail(file, key, "use a safe literal property, `.at(index)`, or `[+index]` for a numeric index");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return scenes;
}

function typecheck(file) {
  const options = {
    strict: true, noEmit: true, skipLibCheck: true, types: [],
    target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX,
  };
  const host = ts.createCompilerHost(options, true);
  const getSourceFile = host.getSourceFile;
  const contract = ts.createSourceFile(contractPath, `
    import type React from "react";
    import type { SceneProps } from "./timing";
    import { scenes } from "./__authored_validation__";
    const components: readonly React.FC<SceneProps>[] = scenes;
  `, options.target, true);
  const files = new Map([[authoredPath, file], [contractPath, contract]]);
  const fileExists = host.fileExists;
  host.fileExists = (name) => files.has(name) || fileExists(name);
  host.getSourceFile = (name, ...args) => files.get(name) ?? getSourceFile(name, ...args);
  host.writeFile = () => { throw new Error("Authored validation must not emit files"); };
  const program = ts.createProgram([authoredPath, contractPath], options, host);
  for (const source of [file, contract]) {
    const diagnostic = program.getSemanticDiagnostics(source)[0] ?? program.getSyntacticDiagnostics(source)[0];
    if (diagnostic) reportDiagnostic(file, diagnostic);
  }
  return program.getTypeChecker();
}

function safePresentation(node, checker, file, accept, allowInk, seen = new Set()) {
  node = unwrap(node);
  if (!node || seen.has(node)) return false;
  if (ts.isStringLiteralLike(node)) return accept(node.text);
  if (ts.isNumericLiteral(node)) return accept(node.text);
  const next = new Set([...seen, node]);
  const safe = (value) => safePresentation(value, checker, file, accept, allowInk, next);
  if (ts.isConditionalExpression(node)) return safe(node.whenTrue) && safe(node.whenFalse);
  if (ts.isIdentifier(node)) {
    const declaration = ownDeclaration(checker, file, node);
    return !!declaration && ts.isVariableDeclaration(declaration) && !!(declaration.parent.flags & ts.NodeFlags.Const) && safe(declaration.initializer);
  }
  if (allowInk && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
    const specifier = valueSymbol(checker, node.expression)?.declarations?.[0];
    return !!specifier && ts.isImportSpecifier(specifier) && (specifier.propertyName ?? specifier.name).text === "ink" &&
      specifier.parent.parent.parent.moduleSpecifier.text === "./kit" &&
      /^(?:black|blue|red|green|faint|paper)$/.test(node.name.text);
  }
  return false;
}

const localFragment = (text) => /^(?:none|url\(#[\w-]+\))$/.test(text);
const safePaint = (text) => text.length <= 100 && (
  /^[\w#% .,+/-]+$/i.test(text) || localFragment(text) ||
  /^(?:rgb[a]?|hsl[a]?|hwb|oklch|oklab|lch|lab)\([^()]*\)$/i.test(text)
);
function checkBehavior(file, checker, scenes) {
  for (const scene of scenes.elements) {
    if (!componentDeclaration(ownDeclaration(checker, file, scene))) fail(file, scene, `${scene.text} must be a local function component`);
  }
  function validateStyle(node) {
    const style = unwrap(node);
    if (!style || !ts.isObjectLiteralExpression(style)) fail(file, node, "use an inline style object with approved drawing properties");
    for (const property of style.properties) {
      const name = literalKey(property.name);
      if (!(ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) || !styleProperties.has(name)) {
        fail(file, property, "style property is not allowed; use drawing and layout styles only");
      }
      if (stylePaint.has(name) && !safePresentation(property.initializer ?? property.name, checker, file, safePaint, true)) {
        fail(file, property, "use a plain color literal or kit ink in styles");
      }
      if (styleFragments.has(name) && !safePresentation(property.initializer ?? property.name, checker, file, localFragment, false)) {
        fail(file, property, `use a local SVG reference such as url(#shape) for ${name} in style`);
      }
    }
  }
  function validateTag(node) {
    const tag = node.tagName;
    const native = ts.isIdentifier(tag) && /^[a-z]/.test(tag.text);
    const fragment = ts.isPropertyAccessExpression(tag) && tag.expression.getText(file) === "React" && tag.name.text === "Fragment";
    if (native ? !svgAndHtml.has(tag.text) : !fragment &&
        (!ts.isIdentifier(tag) || !(componentDeclaration(ownDeclaration(checker, file, tag)) ||
          (ts.isImportSpecifier(valueSymbol(checker, tag)?.declarations?.[0] ?? file) &&
           valueSymbol(checker, tag).declarations[0].parent.parent.parent.moduleSpecifier.text === "./kit")))) {
      fail(file, tag, "JSX must use approved SVG/HTML tags, kit components, or local function components");
    }
    for (const attribute of node.attributes.properties) {
      if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) fail(file, attribute, "use plain JSX attributes");
      const name = attribute.name.text;
      if (forbiddenAttribute.test(name) || (native && !drawingAttributes.has(name) && !/^aria-[\w-]+$/.test(name))) {
        fail(file, attribute, `JSX attribute ${name} is not allowed for drawing`);
      }
      const value = attribute.initializer;
      const expression = value && ts.isJsxExpression(value) ? value.expression : value;
      if (name === "style") validateStyle(expression ?? attribute);
      if (paintAttributes.has(name) && !safePresentation(expression, checker, file, safePaint, true)) {
        fail(file, attribute, `use a plain color literal or kit ink for ${name}`);
      }
      if (fragmentAttributes.has(name) && !safePresentation(expression, checker, file, localFragment, false)) {
        fail(file, attribute, `use a local SVG reference such as url(#shape) for ${name}`);
      }
    }
  }
  const functions = new Map();
  const keys = new Map();
  let synthetic = 0;
  const addFunction = (key, node, body) => {
    if (!body) return;
    functions.set(key, { node, body });
    keys.set(node, key);
  };
  const objectFunctionKey = (node) => {
    const property = ts.isMethodDeclaration(node) ? node : node.parent;
    if (!((ts.isPropertyAssignment(property) || ts.isMethodDeclaration(property)))) return `function#${synthetic++}`;
    const names = [literalKey(property.name)];
    let current = property.parent;
    while (current) {
      if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name)) {
        return `${current.name.text}.${names.reverse().join(".")}`;
      }
      if (ts.isObjectLiteralExpression(current)) {
        current = current.parent;
        continue;
      }
      if ((ts.isPropertyAssignment(current) || ts.isMethodDeclaration(current)) && current.name) {
        const name = literalKey(current.name);
        if (!name) break;
        names.push(name);
        current = current.parent;
        continue;
      }
      break;
    }
    return `function#${synthetic++}`;
  };
  const propertyPath = (node) => {
    const names = [node.name.text];
    let current = unwrap(node.expression);
    while (current && ts.isPropertyAccessExpression(current)) {
      names.push(current.name.text);
      current = unwrap(current.expression);
    }
    return current && ts.isIdentifier(current) ? `${current.text}.${names.reverse().join(".")}` : null;
  };
  const collectDeclarations = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) addFunction(node.name.text, node, node.body);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const initializer = unwrap(node.initializer);
      if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
        addFunction(node.name.text, node, initializer.body);
      }
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const declaration = node.parent;
      const key = ts.isVariableDeclaration(declaration) && ts.isIdentifier(declaration.name)
        ? declaration.name.text
        : ts.isPropertyAssignment(declaration) || ts.isMethodDeclaration(declaration)
          ? objectFunctionKey(node)
          : `function#${synthetic++}`;
      addFunction(key, node, node.body);
    }
    if (ts.isMethodDeclaration(node) && node.body) addFunction(objectFunctionKey(node), node, node.body);
    ts.forEachChild(node, collectDeclarations);
  };
  collectDeclarations(file);
  const collectAliases = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const initializer = unwrap(node.initializer);
      const path = initializer && ts.isPropertyAccessExpression(initializer) ? propertyPath(initializer) : null;
      const aliased = initializer && ts.isIdentifier(initializer) && functions.has(initializer.text)
        ? functions.get(initializer.text)
        : path && functions.has(path)
          ? functions.get(path)
          : undefined;
      if (aliased && !functions.has(node.name.text)) addFunction(node.name.text, node, aliased.body);
    }
    ts.forEachChild(node, collectAliases);
  };
  collectAliases(file);
  const graph = new Map([...functions].map(([key]) => [key, []]));
  for (const [key, value] of functions) {
    const edges = graph.get(key);
    const collect = (node) => {
      if (node !== value.node && (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) ||
        ts.isFunctionExpression(node) || ts.isMethodDeclaration(node))) {
        const nestedKey = keys.get(node);
        if (nestedKey) edges.push(nestedKey);
        return;
      }
      if (ts.isIdentifier(node) && functions.has(node.text)) edges.push(node.text);
      if (ts.isPropertyAccessExpression(node)) {
        const path = propertyPath(node);
        if (path && functions.has(path)) edges.push(path);
      }
      ts.forEachChild(node, collect);
    };
    collect(value.body);
  }
  const visiting = new Set();
  const done = new Set();
  const cycle = (key) => {
    if (done.has(key)) return;
    if (visiting.has(key)) fail(file, functions.get(key).node, `recursive helper ${key} is not allowed`);
    visiting.add(key);
    for (const next of graph.get(key) ?? []) cycle(next);
    visiting.delete(key);
    done.add(key);
  };
  for (const key of graph.keys()) cycle(key);
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) validateTag(node);
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      if (ts.isIdentifier(callee) && callee.text === "Array") {
        fail(file, node, "Array(n) is not allowed; use a finite array literal");
      }
      if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) &&
          callee.expression.text === "Array" && (callee.name.text === "from" || callee.name.text === "of")) {
        fail(file, node, `${callee.name.text} can allocate from a hostile length; use a finite array literal`);
      }
      if (!ts.isIdentifier(callee) && !ts.isPropertyAccessExpression(callee)) {
        fail(file, node, "call helpers directly or through a named property");
      }
      if (ts.isIdentifier(callee)) {
        const declaration = ownDeclaration(checker, file, callee);
        const initializer = declaration && ts.isVariableDeclaration(declaration) ? unwrap(declaration.initializer) : undefined;
        if (initializer && (ts.isIdentifier(initializer) || ts.isPropertyAccessExpression(initializer) ||
            ts.isElementAccessExpression(initializer))) {
          fail(file, node, "call helpers directly or through a named property");
        }
      }
    }
    if (ts.isPropertyAccessExpression(node) && dangerousMethods.has(node.name.text)) {
      fail(file, node.name, `${node.name.text} is not allowed; use finite non-mutating array and string helpers`);
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Math" && !finiteMath.has(node.name.text)) {
      fail(file, node.name, `Math.${node.name.text} is not allowed; use deterministic frame math`);
    }

    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const symbol = valueSymbol(checker, node);
      const declaration = symbol?.valueDeclaration;
      const isValue = (!ts.isPropertyAccessExpression(parent) || parent.name !== node) &&
        (!ts.isQualifiedName(parent) || parent.right !== node) &&
        (!ts.isJsxAttribute(parent) || parent.name !== node) &&
        (!ts.isBindingElement(parent) || parent.propertyName !== node) &&
        (!ts.isImportSpecifier(parent) || parent.name !== node) &&
        (!ts.isJsxOpeningElement(parent) && !ts.isJsxClosingElement(parent) && !ts.isJsxSelfClosingElement(parent) || parent.tagName !== node) &&
        (parent.name !== node || ts.isShorthandPropertyAssignment(parent));
      if (isValue && unsafeGlobals.has(node.text)) fail(file, node, `global ${node.text} is not allowed; use frame data and drawing helpers`);
      if (isValue && declaration && declaration.getSourceFile() !== file && !safeGlobals.has(node.text)) {
        fail(file, node, `global ${node.text} is not allowed; use frame data and drawing helpers`);
      }
      const isProperty = ts.isPropertyAccessExpression(parent) && parent.expression === node;
      if (isValue && node.text === "Object" && declaration?.getSourceFile() !== file &&
          !(isProperty && objectMethods.has(parent.name.text))) {
        fail(file, node, "use only Object.keys, Object.values, Object.entries, or Object.is");
      }
      if (isValue && node.text === "React" &&
          !(ts.isQualifiedName(parent) || (isProperty && parent.name.text === "Fragment"))) {
        fail(file, node, "use React only for types and React.Fragment");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

export function validateAuthoredCode(code, sceneCount) {
  if (typeof code !== "string" || !code.trim() || code.length > MAX_LENGTH) {
    fail(null, null, `provide TSX code up to ${MAX_LENGTH} characters`);
  }
  if (!Number.isSafeInteger(sceneCount) || sceneCount < 1) fail(null, null, "expected a positive scene count");
  if (directives.test(code)) fail(null, null, "TypeScript, JSX, and bundler directives are not allowed");
  try {
    const file = ts.createSourceFile(authoredPath, code, ts.ScriptTarget.ES2023, true, ts.ScriptKind.TSX);
    if (file.parseDiagnostics.length) reportDiagnostic(file, file.parseDiagnostics[0]);
    if (file.referencedFiles.length || file.typeReferenceDirectives.length || file.libReferenceDirectives.length ||
        file.amdDependencies.length || file.moduleName || file.hasNoDefaultLib) {
      fail(file, null, "resolution directives are not allowed");
    }
    const scenes = checkSyntax(file, sceneCount);
    checkBehavior(file, typecheck(file), scenes);
  } catch (error) {
    if (error instanceof RangeError) fail(null, null, "nesting is too deep; simplify the expression");
    throw error;
  }
}
