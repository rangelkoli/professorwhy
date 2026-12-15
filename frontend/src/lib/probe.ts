export type Concept = {
  title: string;
  objective: string;
  question: string;
  options: string[];
  answer: number;
};
export type Probe = { title: string; concepts: Concept[] };
export type ConceptState = "known" | "missing" | "uncertain";

export const NOT_SURE = 4;

export function score(
  concepts: { answer: number }[],
  chosen: number[],
): { states: ConceptState[]; done: boolean } {
  const states = concepts.map((concept, index): ConceptState => {
    if (index >= chosen.length) return "uncertain";
    return chosen[index] === concept.answer ? "known" : "missing";
  });
  const asked = states.slice(0, chosen.length);
  const twoMisses = asked.length >= 2 && asked.slice(-2).every((state) => state === "missing");
  return { states, done: asked.length === states.length || twoMisses };
}
