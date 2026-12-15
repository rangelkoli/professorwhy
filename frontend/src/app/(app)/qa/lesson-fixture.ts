import type { Lesson } from "@/lib/lessons";

export const lessonFixture: Lesson = {
  objective: "You will be able to trace a hostname from your browser to an IP address.",
  misconception: "That the browser knows where a site lives, rather than asking a chain of servers.",
  parts: [
    {
      prose: "Typing a name gives the browser nothing it can connect to. It needs an address first.",
    },
    {
      prose: "The resolver asks the root, which points at the right top-level domain. Nobody knows the whole answer.",
      scene: {
        title: "Resolution order",
        root: {
          t: "row",
          gap: 46,
          kids: [
            { t: "node", id: "you", label: "Browser" },
            { t: "node", id: "res", label: "Resolver" },
            { t: "node", id: "root", label: "Root" },
            { t: "node", id: "tld", label: ".com" },
          ],
        },
        edges: [
          { from: "you", to: "res", label: "query" },
          { from: "res", to: "root" },
          { from: "root", to: "tld" },
        ],
      },
    },
    {
      prose: "The answer comes back with a time to live, so the next lookup can skip the walk.",
    },
    {
      prose: "A cached answer that expires too late is how a moved site stays broken for hours.",
      scene: {
        title: "Cache lifetime",
        root: {
          t: "free",
          w: 300,
          h: 96,
          kids: [
            { t: "shape", shape: "line", at: [20, 62], to: [280, 62], tone: "muted", weight: 2 },
            { t: "shape", shape: "rect", at: [150, 32], w: 180, h: 24, tone: 1, alpha: 0.18 },
            { t: "text", text: "fresh", at: [96, 32], small: true },
            { t: "text", text: "stale", at: [216, 32], small: true },
            { t: "text", text: "0s", at: [20, 80], small: true },
            { t: "text", text: "ttl", at: [150, 80], small: true },
            { t: "text", text: "now", at: [280, 80], small: true },
          ],
        },
      },
    },
    {
      prose: "Now say it back without the diagram.",
      teachBack: "Explain to a friend why clearing your DNS cache fixes a site that moved.",
    },
  ],
  check: [
    {
      question: "Your site moved to a new server an hour ago. Some visitors still reach the old one. Why?",
      options: [
        "Their resolver is still returning the old record until its time to live runs out.",
        "Their browser has the old page saved and will not ask again.",
        "The new server has not been added to the root zone yet.",
        "Their internet provider blocks new addresses for a day.",
      ],
      explanation:
        "The record is cached with a lifetime. Until that expires, a resolver answers from its copy and never asks again.",
      answer: 0,
    },
    {
      question: "What does the root server actually return for a name it has never seen?",
      options: [
        "The final address, because the root holds every record.",
        "A referral to the server for that top-level domain.",
        "Nothing, which is why the lookup fails.",
        "A list of every resolver that asked before.",
      ],
      explanation:
        "The root only knows which server is responsible for each top-level domain. It refers, it does not answer.",
      answer: 1,
    },
  ],
};
