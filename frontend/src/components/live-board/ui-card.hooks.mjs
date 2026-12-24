import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";

const uiCardUrl = new URL("./ui-card.tsx", import.meta.url).href;

/** Lets node load ui-card.tsx: transpiles its JSX and resolves the extensionless imports that lead to and from it. */
export const registerUiCard = () =>
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "./ui-card") return next(uiCardUrl, context);
      if (context.parentURL === uiCardUrl && specifier.startsWith("./")) return next(new URL(`${specifier}.ts`, uiCardUrl).href, context);
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url !== uiCardUrl) return next(url, context);
      const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
