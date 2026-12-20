import assert from "node:assert/strict";
import { test } from "node:test";
import { validateAuthoredCode } from "./authored-guard.mjs";

const imports = `import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Box, Canvas, Label, Line, Oval, ink } from "./kit";
import type { SceneProps } from "./timing";`;

const good = `${imports}

type Coin = { value: number; y: number };
type BadProps = SceneProps & { extra: string };

const flip = (coin: Coin, progress: number): Coin => ({ value: coin.value, y: coin.y });
const safeIndex = (coins: Coin[], frame: number) => coins.at(Math.round(frame / 10));
const showIndex = (coins: Coin[], frame: number) => coins[+Math.round(frame / 10)];

const Scene1: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const [intro] = scene.sentences;
  const draw = interpolate(frame, [intro.startFrame, intro.startFrame + 20], [0, 1], {
    extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic),
  });
  const bounce = spring({ frame: frame - intro.startFrame, fps, config: { damping: 100 } });
  const y = 400 + 80 * Math.sin(Math.PI * bounce);
  return (
    <Canvas>
      <defs>
        <linearGradient id="paint">
          <stop offset="0" stopColor={ink.blue} />
          <stop offset="1" stopColor={ink.green} />
        </linearGradient>
      </defs>
      <rect x={180} y={y - 40} width={140} height={20} fill="url(#paint)" opacity={draw} />
      <g opacity={1 - draw} style={{ top: 0, left: "10%", width: "100%", color: ink.blue }}>
        {[{ value: 3, y }, { value: 8, y: y + 20 }].map(({ value, y: coinY }) => (
          <React.Fragment key={String(value)}>
            <Circle value={value} y={coinY} draw={draw} />
            {value > 5 ? <Oval cx={value * 40} cy={coinY} w={30} h={30} fill={ink.paper} draw={draw} /> : null}
          </React.Fragment>
        ))}
      </g>
      <Box x={200} y={y} w={100} h={80} draw={draw} />
      <Line x1={200} y1={y + 80} x2={300} y2={y} color={ink.red} draw={draw} />
      <Label x={250} y={y + 40} text={\`value \${intro.text}\`} size={36} />
    </Canvas>
  );
};

const Circle: React.FC<{ value: number; y: number; draw: number }> = ({ value, y, draw }) => (
  <circle cx={value * 40} cy={y} r={12} fill={ink.green} opacity={draw} style={{ opacity: draw, display: "flex" }} />
);

export const scenes = [Scene1];
`;

const goodTwo = good.replace(
  "export const scenes = [Scene1];",
  `const Scene2: React.FC<SceneProps> = ({ scene }) => {
    const frame = useCurrentFrame();
    const draw = interpolate(frame, [scene.sentences[0].startFrame, scene.sentences[0].startFrame + 30], [0, 1], {
      extrapolateLeft: "clamp", extrapolateRight: "clamp",
    });
    return (
      <Canvas>
        <Box x={300} y={500} w={480} h={180} draw={draw} />
        <Label x={540} y={590} text="scene two" size={48} draw={draw} />
      </Canvas>
    );
  };

  export const scenes = [Scene1, Scene2];`,
);

const reject = (message, code = good, sceneCount = 1) => {
  assert.throws(() => validateAuthoredCode(code, sceneCount), (error) => {
    assert.match(error.message, /^Authored code(?: \d+:\d+)?: .+\.$/);
    assert.match(error.message, message);
    return true;
  });
};

const change = (from, to) => good.replaceAll(from, to);

test("accepts realistic frame-driven TSX", () => {
  validateAuthoredCode(good, 1);
  validateAuthoredCode(goodTwo, 2);
});

test("enforces input and scene-count contract", () => {
  reject(/provide TSX code up to 60000 characters\./, "");
  reject(/provide TSX code up to 60000 characters\./, "x".repeat(60001));
  reject(/expected a positive scene count\./, good, 0);
  reject(/expected 2 scene components, found 1\./, good, 2);
  reject(/the only export must be `export const scenes = \[Scene1, \.\.\.\]`\./, change("export const scenes = [Scene1];", "export const scenes = [Scene1];\nexport const extra = 1;"));
  reject(/scene 1 must be Scene1\./, change("const Scene1: React.FC<SceneProps>", "const Other: React.FC<SceneProps>").replaceAll("scenes = [Scene1]", "scenes = [Other]"));
  reject(/the only export must be `export const scenes = \[Scene1, \.\.\.\]`\./, change("const Scene1", "export const Scene1"));
});

test("rejects unsafe imports and resolution directives", () => {
  reject(/import "node:fs" is not allowed\./, `${imports}\nimport fs from "node:fs";\n${good.slice(imports.length)}`);
  reject(/import "https:\/\/evil\./, `import data from "https://evil.example";\n${good}`);
  reject(/E is not an approved import from remotion\./, change("import { Easing,", "import { Easing as E,").replaceAll("Easing.", "E."));
  reject(/use `import React from "react"`\./, change("import React from \"react\";", "import * as React from \"react\";"));
  reject(/use `import type \{ SceneProps \} from "\.\/timing"`\./, change("import type { SceneProps }", "import { SceneProps }"));
  reject(/dynamic imports, import types, meta properties, and re-exports are not allowed\./, change("const flip =", "const evil = import.meta.url;\nconst flip ="));
  reject(/dynamic imports, import types, meta properties, and re-exports are not allowed\./, change("const safeIndex =", "const evil: import('node:fs').Stats = undefined;\nconst safeIndex ="));
  reject(/TypeScript, JSX, and bundler directives are not allowed\./, `${good}\n// @ts-ignore\n`);
  reject(/TypeScript, JSX, and bundler directives are not allowed\./, change("import React from \"react\";", "import React from 'react'; /* webpackIgnore: true */"));
  reject(/TypeScript, JSX, and bundler directives are not allowed\./, `/// <reference path="./evil.ts" />\n${good}`);
  reject(/the only export must be `export const scenes = \[Scene1, \.\.\.\]`\./, change("const flip =", "export type Extra = string;\nconst flip ="));
});

test("rejects host access, mutation, and unsupported syntax", () => {
  reject(/global Date is not allowed; use frame data and drawing helpers\./, change("const flip =", "const host = Date.now();\nconst flip ="));
  reject(/global globalThis is not allowed; use frame data and drawing helpers\./, change("const [intro] =", "const host = globalThis;\nconst [intro] ="));
  reject(/use only Object\.keys, Object\.values, Object\.entries, or Object\.is\./, change("const safeIndex =", "const host = Object.assign({}, {});\nconst safeIndex ="));
  reject(/use a type annotation or `satisfies` instead of a type assertion\./, change("const safeIndex =", "const evil = [] as Array<string>;\nconst safeIndex ="));
  reject(/NewExpression is not allowed; use plain typed drawing helpers\./, change("const safeIndex =", "const evil = new Date();\nconst safeIndex ="));
  reject(/use explicit property names and JSX attributes; object and JSX spreads are not allowed\./, change("const flip =", "const spread: { x: number } = { ...({ x: 1 }) };\nconst flip ="));
  reject(/use a safe literal property, `\.at\(index\)`, or `\[\+index\]` for a numeric index\./, change("coins.at(Math.round(frame / 10))", "coins[`${frame}`]"));
  reject(/use React only for types and React\.Fragment\./, change("const Scene1", "const evil = React.forwardRef(() => null);\nconst Scene1"));
  reject(/each scene must accept SceneProps and return React content\./, change("React.FC<SceneProps>", "React.FC<BadProps>"));
});

test("rejects browser and event escape hatches", () => {
  reject(/JSX attribute onClick is not allowed for drawing\./, change("<g opacity", "<g onClick={() => null} opacity"));
  reject(/JSX must use approved SVG\/HTML tags, kit components, or local function components\./, change("<Canvas>", "<Canvas><script />"));
  reject(/JSX attribute href is not allowed for drawing\./, change("<g opacity", '<a href="https://evil.example" />\n      <g opacity'));
  reject(/use a plain color literal or kit ink for fill\./, change("fill={ink.green}", 'fill={"javascript:alert(1)"}'));
  reject(/use a plain color literal or kit ink in styles\./, change("color: ink.blue", 'color: "javascript:alert(1)"'));
  reject(/style property is not allowed; use drawing and layout styles only\./, change('display: "flex"', 'backgroundImage: "url(https://evil.example)"'));
  reject(/use a local SVG reference such as url\(#shape\) for clipPath in style\./, change('style={{ top: 0, left: "10%", width: "100%", color: ink.blue }}', 'style={{ clipPath: "url(https://evil.example)" }}'));
  reject(/JSX must use approved SVG\/HTML tags, kit components, or local function components\./, change("<g opacity", '<video src="https://evil.example" />\n      <g opacity'));
});

test("rejects unbounded browser work", () => {
  reject(/loops are not allowed; use array helpers over finite data\./, change("const frame = useCurrentFrame();", "while (true) {}\n    const frame = useCurrentFrame();"));
  reject(/use const for every local value\./, change("const frame = useCurrentFrame();", "let flip = 1;\n    const unused = flip;\n    const frame = useCurrentFrame();"));
  reject(/mutation is not allowed; compute values with const helpers\./, change("const frame = useCurrentFrame();", "const box = { x: 1 }; box.x += 1;\n    const frame = useCurrentFrame();"));
  reject(/regular expressions are not allowed; use plain string helpers\./, change("const frame = useCurrentFrame();", "const evil = /(a+)+b/;\n    const frame = useCurrentFrame();"));
  reject(/Math.random is not allowed; use deterministic frame math\./, change("const frame = useCurrentFrame();", "const evil = Math.random();\n    const frame = useCurrentFrame();"));
  reject(/repeat is not allowed; use finite non-mutating array and string helpers\./, change("const frame = useCurrentFrame();", 'const evil = "x".repeat(1e9);\n    const frame = useCurrentFrame();'));
  reject(/match is not allowed; use finite non-mutating array and string helpers\./, change("const frame = useCurrentFrame();", 'const evil = "(a+)+b".match("(a+)+b");\n    const frame = useCurrentFrame();'));
  reject(/Array\(n\) is not allowed; use a finite array literal\./, change("const frame = useCurrentFrame();", "const evil = Array(1e9);\n    const frame = useCurrentFrame();"));
  reject(/recursive helper loop is not allowed\./, change("const frame = useCurrentFrame();", "const loop = (): number => loop();\n    const evil = loop();\n    const frame = useCurrentFrame();"));
  reject(/call helpers directly or through a named property\./, change("const frame = useCurrentFrame();", "const pick = () => 1; const dynamic = [pick]; const evil = dynamic[0]();\n    const frame = useCurrentFrame();"));
  reject(/destructure call results or use explicit object properties\./, change("const frame = useCurrentFrame();", "const helpers = { draw: () => 1 }; const { draw } = helpers;\n    const frame = useCurrentFrame();"));
  reject(/call helpers directly or through a named property\./, change("const frame = useCurrentFrame();", "const helpers = { draw: () => 1 }; const alias = helpers.draw; const evil = alias();\n    const frame = useCurrentFrame();"));
  reject(/recursive helper alias is not allowed\./, change("const frame = useCurrentFrame();", "const helpers = { draw: (): unknown => { const alias = helpers.draw; return [1].map(alias); } }; const evil = helpers.draw();\n    const frame = useCurrentFrame();"));
  reject(/recursive helper helpers.nested.draw is not allowed\./, change("const frame = useCurrentFrame();", "const helpers = { nested: { draw: (): unknown => helpers.nested.draw() } }; const evil = helpers.nested.draw();\n    const frame = useCurrentFrame();"));
  reject(/mutation is not allowed; compute values with const helpers\./, change("const frame = useCurrentFrame();", "const box = { x: 1 }; box.x++;\n    const frame = useCurrentFrame();"));
  reject(/recursive helper Scene1 is not allowed\./, change("<Canvas>", "<Canvas><Scene1 scene={scene} />"));
  reject(/recursive helper Scene1 is not allowed\./, change("const frame = useCurrentFrame();", "[].map(() => Scene1({ scene }));\n    const frame = useCurrentFrame();"));
  reject(/exception handling, labels, delete, throw, and debugger are not allowed in scenes\./, change("const frame = useCurrentFrame();", 'throw "fail";\n    const frame = useCurrentFrame();'));
});

test("rejects invalid code and type errors", () => {
  reject(/Identifier expected\./, change("<Canvas>", "<Canvas"));
  reject(/is not assignable to/, change("size={36}", 'size={"36"}'));
  reject(/Cannot find name 'missing'\./, change("const Scene1", "const evil: number = missing;\nconst Scene1"));
  const nested = change(
    "const frame = useCurrentFrame();",
    `const evil = ${"(".repeat(12000)}1${")".repeat(12000)};\n    const frame = useCurrentFrame();`,
  );
  reject(/nesting is too deep; simplify the expression\./, nested);
});
