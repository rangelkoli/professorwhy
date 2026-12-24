import "./openui-devtools-off";

import { createLibrary, createParser, defineComponent, mergeStatements, Renderer, tagSchemaId, useTriggerAction } from "@openuidev/react-lang";
import { createContext, useContext, useState } from "react";
import { z } from "zod";

import type { UiData } from "./board";

const MAX_SOURCE = 8000;

const CanAnswer = createContext(false);

// The parser drops a value of the wrong type from its array, which would shift every later cell one
// column left. Unquoted numbers are accepted for that reason; the prompt still asks for strings.
const label = z.union([z.string(), z.number(), z.boolean()]);
const labels = z.array(label);
tagSchemaId(label, "string");
tagSchemaId(labels, "string[]");

const Row = defineComponent({
  name: "Row",
  description: "One table row, one cell per column. The first cell names the row. emphasis highlights it.",
  props: z.object({ cells: labels, emphasis: z.boolean().optional() }),
  // Table draws its rows itself, because padding a row needs the column count.
  component: () => null,
});

const Table = defineComponent({
  name: "Table",
  description: "A comparison or lookup table.",
  props: z.object({ columns: labels, rows: z.array(Row.ref) }),
  component: ({ props: { columns, rows } }) => (
    <table className="ui-table">
      <thead>
        <tr>
          {columns.map((column, i) => (
            <th key={i} scope="col">
              {String(column ?? "")}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows
          .filter((row) => row.typeName === "Row")
          .map(({ props: { cells, emphasis } }, i) => (
            <tr key={i} className={emphasis ? "emphasis" : undefined} aria-current={emphasis || undefined}>
              {columns.map((_, j) => {
                const cell = String(cells[j] ?? "");
                return j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                );
              })}
            </tr>
          ))}
      </tbody>
    </table>
  ),
});

function QuizView({ question, options }: { question: string; options: string[] }) {
  const answer = useTriggerAction();
  const enabled = useContext(CanAnswer);
  const [picked, setPicked] = useState("");
  return (
    <fieldset className="ui-quiz" disabled={!enabled}>
      <legend>{question}</legend>
      {options.map((option, i) => {
        // Keyed by the question too, so a new question in the same place starts unanswered.
        const key = `${i} ${option} ${question}`;
        return (
          <button
            key={key}
            type="button"
            className="nodrag nopan"
            aria-pressed={picked === key}
            onClick={(event) => {
              event.stopPropagation();
              setPicked(key);
              void answer(`My answer to "${question}": ${option}`);
            }}
          >
            {option}
          </button>
        );
      })}
    </fieldset>
  );
}

const Quiz = defineComponent({
  name: "Quiz",
  description: "One question with tappable options. The learner's pick is sent to you as a message.",
  props: z.object({ question: label, options: labels }),
  component: ({ props }) => <QuizView question={String(props.question)} options={props.options.map(String)} />,
});

const Card = defineComponent({
  name: "Card",
  description: "The whole card: a title above its content.",
  props: z.object({ title: label, children: z.array(z.union([Table.ref, Quiz.ref])) }),
  component: ({ props, renderNode }) => (
    <>
      <h2 className="ui-title">{String(props.title)}</h2>
      {renderNode(props.children)}
    </>
  ),
});

export const library = createLibrary({ root: "Card", components: [Card, Table, Row, Quiz] });
const parser = createParser(library.toJSONSchema(), library.root);

/** Folds a show_ui call into the card's source: text with a `root` replaces the card, any other text extends it. */
export function mergeCard(previous: string | undefined, text: string): { source: string; title: string } | { error: string } {
  // Merging into nothing strips a code fence and keeps only statements, so prose comes back empty.
  const incoming = mergeStatements("", text);
  if (!incoming) return { error: "ui has no OpenUI statements" };
  const replaces = parser.parse(incoming).root?.statementId === "root";
  if (!replaces && previous === undefined) return { error: "a new card needs a valid root = Card(...) statement" };
  const source = mergeStatements(replaces ? incoming : previous!, incoming);
  if (source.length > MAX_SOURCE) return { error: `the card is over ${MAX_SOURCE} characters` };
  const title = parser.parse(source).root?.props.title;
  // An expression or a root other than Card leaves no plain title.
  if (title == null || typeof title === "object") return { error: "the card has no valid root = Card(title, children)" };
  return { source, title: String(title) };
}

export default function UiCard({ data, ask }: { data: UiData; ask?: (question: string) => void }) {
  return (
    <CanAnswer value={!!ask}>
      <Renderer response={data.source} library={library} onAction={(event) => ask?.(event.humanFriendlyMessage)} />
    </CanAnswer>
  );
}
