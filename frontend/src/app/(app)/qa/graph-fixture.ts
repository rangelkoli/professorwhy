import type { TopicGraph } from "@/lib/graph";
import type { Project, Topic, TopicStatus } from "@/lib/projects";

type RawTopic = {
  id: string;
  title: string;
  body: string;
  status: TopicStatus;
  requires?: string[];
};

const rawTopics: RawTopic[] = [
  {
    id: "step-1",
    title: "Names to numbers",
    body: "DNS maps a name people can read to an address machines can route to.",
    status: "done",
    requires: [],
  },
  {
    id: "step-2",
    title: "The resolver",
    body: "Your machine asks a resolver, which walks the hierarchy on your behalf.",
    status: "todo",
    requires: ["step-1"],
  },
  {
    id: "step-3",
    title: "Root, TLD, authoritative",
    body: "Each level points one step closer until the authoritative server answers.",
    status: "todo",
    requires: ["step-1"],
  },
  {
    id: "step-4",
    title: "Caching and TTL",
    body: "Every answer carries a lifetime, and every layer along the way stores it.",
    status: "current",
    requires: ["step-2", "step-3"],
  },
  {
    id: "step-5",
    title: "Records that matter",
    body: "A and AAAA give addresses; CNAME aliases; MX and TXT point elsewhere.",
    status: "todo",
  },
  {
    id: "step-6",
    title: "Where it breaks",
    body: "Stale cache, split-horizon views, and slow negative answers for typos.",
    status: "todo",
    requires: ["step-1", "step-5"],
  },
];

function normalize(topics: RawTopic[]): Topic[] {
  const ids = topics.map((topic) => topic.id);
  return topics.map((topic, index) => {
    const earlier = new Set(ids.slice(0, index));
    const requires =
      topic.requires === undefined
        ? index
          ? [ids[index - 1]]
          : []
        : [...new Set(topic.requires)].filter((id) => earlier.has(id));
    return { id: topic.id, title: topic.title, body: topic.body, status: topic.status, requires };
  });
}

export const projectFixture: Project = {
  id: "1",
  title: "Understand DNS",
  goal: "Know what happens between typing a name and reaching a server.",
  topics: normalize(rawTopics),
};

export const graphFixture: TopicGraph = {
  ideas: [
    {
      id: "browser",
      kind: "concept",
      label: "Browser",
      summary: "The browser needs an address before it can connect to a site.",
      parts: [0],
    },
    {
      id: "resolver",
      kind: "concept",
      label: "Resolver",
      summary: "The resolver walks the DNS hierarchy on your behalf.",
      parts: [1, 2],
    },
    {
      id: "root",
      kind: "concept",
      label: "Root server",
      summary: "The root points at the right top-level domain.",
      parts: [2],
    },
    {
      id: "tld",
      kind: "concept",
      label: "TLD server",
      summary: "The TLD server points at the authoritative server.",
      parts: [2],
    },
    {
      id: "authoritative",
      kind: "concept",
      label: "Authoritative server",
      summary: "The authoritative server holds the record for the name.",
      parts: [2],
    },
    {
      id: "ttl",
      kind: "concept",
      label: "Time to live",
      summary: "Every cached answer carries a lifetime.",
      parts: [3],
    },
    {
      id: "cache",
      kind: "concept",
      label: "Resolver cache",
      summary: "The resolver keeps answers until their lifetime ends.",
      parts: [3],
    },
    {
      id: "stale",
      kind: "misconception",
      label: "Stale answers",
      summary: "A resolver keeps an answer for as long as it is running.",
      parts: [3],
    },
    {
      id: "fresh",
      kind: "claim",
      label: "Expired answers are dropped",
      summary: "When the lifetime ends the answer is dropped and the next lookup asks upstream.",
      parts: [3, 4],
    },
  ],
  links: [
    { from: "browser", to: "resolver", relation: "leads to" },
    { from: "resolver", to: "root", relation: "leads to" },
    { from: "root", to: "tld", relation: "leads to" },
    { from: "tld", to: "authoritative", relation: "leads to" },
    { from: "resolver", to: "cache", relation: "leads to" },
    { from: "cache", to: "ttl", relation: "requires" },
    { from: "ttl", to: "cache", relation: "part of" },
    { from: "fresh", to: "stale", relation: "contrasts with" },
  ],
};
