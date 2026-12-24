import type { z } from "zod";

/** One component call, already printed as OpenUI Lang. */
export type Element = { readonly source: string };

type Component<Shape extends z.ZodRawShape> = { name: string; props: z.ZodObject<Shape> };
type Props<Shape extends z.ZodRawShape> = Omit<z.input<z.ZodObject<Shape>>, "children">;

/**
 * Prints a component call. OpenUI Lang arguments are positional, so they follow the schema's key order,
 * and an omitted prop is written as null. Values are JSON, so a quote or newline in a title stays inside its string.
 */
export function element<Shape extends z.ZodRawShape>(
  component: Component<Shape>,
  props: Props<Shape>,
  children: Element[] = [],
): Element {
  const values = props as Record<string, unknown>;
  const args = Object.keys(component.props.shape).map((key) =>
    key === "children" ? `[${children.map((child) => child.source).join(", ")}]` : JSON.stringify(values[key] ?? null),
  );
  return { source: `${component.name}(${args.join(", ")})` };
}
