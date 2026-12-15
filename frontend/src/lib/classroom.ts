// Everything the classroom needs to run in the browser: who is in the room, what the lesson has to
// land, and whether a given explanation lands it. No server call, so the page works before the
// teaching backend exists.

export type ClassroomTopic = { id: string; title: string; body: string };

export type StudentState = "listening" | "hand" | "notes" | "speaking";

export type Look = {
  skin: string;
  skinShade: string;
  hair: string;
  shirt: string;
  style: "bun" | "curls" | "ponytail";
};

export type Classmate = {
  id: string;
  name: string;
  seat: string;
  look: Look;
  state: StudentState;
  question: string;
};

export type Point = { id: string; label: string; keywords: string[] };

const STOP = new Set(
  "the a an and or but of to in into onto out on for with by from as at is are was were be been being it its this that these those their they them there here we you your our not no nor each every all any some more most much many than then when while where which who whom what how why can could may might will would should shall do does did done make makes making turn turns turning give gives given use uses used using one two three first second next last own other same such only just also very".split(
    " ",
  ),
);

function words(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function contentWords(text: string) {
  return words(text).filter((word) => word.length >= 4 && !STOP.has(word));
}

// A clause is a piece of the objective that can be taught on its own. Semicolons and full stops
// split cleanly; commas only when the pieces are long enough to stand alone.
function clauses(body: string) {
  const hard = body
    .split(/[;.]\s*/)
    .map((part) => part.trim())
    .filter((part) => words(part).length >= 3);

  if (hard.length > 1) return hard;

  const soft = body
    .split(/,\s*(?:and\s+)?/)
    .map((part) => part.trim())
    .filter((part) => words(part).length >= 2);

  return soft.length > 1 ? soft : hard;
}

function keywordsFor(text: string) {
  const ranked = [...new Set(contentWords(text))].sort((a, b) => b.length - a.length);
  return ranked.slice(0, 3);
}

// Three points at most: what a teacher can hold in their head while talking. When the objective is
// one short sentence, the title becomes the first thing to say out loud.
export function pointsFor(topic: ClassroomTopic): Point[] {
  const parts = clauses(topic.body);
  const rows = parts.length >= 2 ? parts : [topic.title, topic.body];
  const seen = new Set<string>();

  return rows
    .map((label) => label.trim().replace(/[.,;:]$/, ""))
    .filter((label) => {
      const key = label.toLowerCase();
      if (seen.has(key) || label.length === 0) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3)
    .map((label, index) => ({ id: `p${index}`, label, keywords: keywordsFor(label) }));
}

// Loose enough for a person typing in their own words, strict enough that "it works" lands nothing.
// A word counts when its stem shows up, so "reactions" matches "reaction" and "spends" matches "spend".
export function lands(text: string, point: Point) {
  const said = words(text).join(" ");
  if (words(text).length < 8) return false;
  if (point.keywords.length === 0) return false;

  const hits = point.keywords.filter((keyword) => {
    const stem = keyword.length > 5 ? keyword.slice(0, -1) : keyword;
    return said.includes(stem);
  });

  return point.keywords.length <= 2 ? hits.length === point.keywords.length : hits.length >= 2;
}

export function covered(text: string, points: Point[], already: string[] = []) {
  return points.filter((point) => already.includes(point.id) || lands(text, point)).map((point) => point.id);
}

// The question a student asks when a point has not landed yet. Built from the lesson's own words so
// it reads like someone who was listening, not like a template.
export function questionFor(topic: ClassroomTopic) {
  const word = contentWords(topic.body)[0] ?? contentWords(topic.title)[0] ?? "that";
  return `Where does ${word} actually come in?`;
}

const LOOKS: Record<string, Look> = {
  maya: { skin: "#c98a63", skinShade: "#b2764f", hair: "#2c2320", shirt: "#d9a03c", style: "bun" },
  theo: { skin: "#e3b58f", skinShade: "#cf9c74", hair: "#4a2f22", shirt: "#3c8f86", style: "curls" },
  priya: { skin: "#a86a45", skinShade: "#8e5735", hair: "#241c1a", shirt: "#d4664f", style: "ponytail" },
};

export const classLooks: Look[] = [LOOKS.maya, LOOKS.theo, LOOKS.priya];

export function initialClass(topic: ClassroomTopic): Classmate[] {
  const question = questionFor(topic);
  return [
    {
      id: "maya",
      name: "Maya",
      seat: "Front left",
      look: LOOKS.maya,
      state: "notes",
      question,
    },
    {
      id: "theo",
      name: "Theo",
      seat: "Front right",
      look: LOOKS.theo,
      state: "listening",
      question,
    },
    {
      id: "priya",
      name: "Priya",
      seat: "Back row",
      look: LOOKS.priya,
      state: "hand",
      question,
    },
  ];
}

export const STATE_LABEL: Record<StudentState, string> = {
  listening: "Listening",
  hand: "Hand raised",
  notes: "Taking notes",
  speaking: "Has a question",
};
