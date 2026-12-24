import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";

const src = new URL("../../", import.meta.url).href;

/** Lets node load the app's components: transpiles their JSX and resolves the "@/" alias and extensionless imports. */
export const registerUiCard = () =>
  registerHooks({
    resolve(specifier, context, next) {
      const base = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), src)
        : specifier.startsWith(".") && context.parentURL?.startsWith(src)
          ? new URL(specifier, context.parentURL)
          : null;
      const file = base && [".tsx", ".ts"].map((extension) => new URL(base.href + extension)).find((url) => existsSync(url));
      // Next ships no exports map, so plain node needs the extension on next/link and next/image.
      return next(file?.href ?? specifier.replace(/^next\/[a-z]+$/, "$&.js"), context);
    },
    load(url, context, next) {
      if (!url.startsWith(src) || !url.endsWith(".tsx")) return next(url, context);
      const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
