import type { Lesson } from "@/lib/lessons";

export const lessonFixture: Lesson = {
  objective: "You will be able to trace a hostname from your browser to an IP address.",
  misconception: "That the browser knows where a site lives, rather than asking a chain of servers.",
  parts: [
    {
      prose: "Typing a name gives the browser nothing it can connect to. It needs an address first.",
      scene: {
        title: "Name, not address",
        root: {
          t: "row",
          gap: 60,
          kids: [
            { t: "node", id: "name", label: "example.com", step: 1 },
            {
              t: "node",
              id: "ip",
              label: "93.184.216.34",
              step: 2,
              motion: { kind: "pulse", period: 1.4 },
            },
          ],
        },
        edges: [
          {
            from: "name",
            to: "ip",
            label: "lookup",
            step: 2,
            motion: { kind: "draw", at: 0.1, dur: 1 },
          },
        ],
      },
    },
    {
      prose: "The resolver asks the root, which points at the right top-level domain. Nobody knows the whole answer.",
      scene: {
        title: "Resolution order",
        root: {
          t: "row",
          gap: 46,
          kids: [
            { t: "node", id: "you", label: "Browser", step: 1 },
            { t: "node", id: "res", label: "Resolver", step: 2 },
            { t: "node", id: "root", label: "Root", step: 3 },
            { t: "node", id: "tld", label: ".com", step: 4 },
            {
              t: "dot",
              id: "q",
              tone: 1,
              step: 1,
              motion: [
                { kind: "along", from: "you", to: "tld", dur: 2, loop: true },
                { kind: "pulse", period: 0.8 },
              ],
            },
          ],
        },
        edges: [
          {
            from: "you",
            to: "res",
            label: "query",
            step: 1,
            motion: { kind: "draw", dur: 1.1 },
          },
          { from: "res", to: "root", step: 2, motion: { kind: "draw", at: 0.1, dur: 1.1 } },
          { from: "root", to: "tld", step: 3, motion: { kind: "draw", at: 0.1, dur: 1.1 } },
        ],
      },
    },
    {
      prose: "The answer comes back with a time to live, so the next lookup can skip the walk.",
      scene: {
        title: "Return trip",
        root: {
          t: "row",
          gap: 50,
          kids: [
            { t: "node", id: "res2", label: "Resolver", step: 1 },
            {
              t: "node",
              id: "cache",
              label: "Cache",
              step: 2,
              motion: { kind: "pulse", period: 1.2 },
            },
            { t: "node", id: "browser", label: "Browser", step: 3 },
          ],
        },
        edges: [
          {
            from: "res2",
            to: "cache",
            label: "store",
            step: 2,
            motion: { kind: "draw", dur: 0.9 },
          },
          {
            from: "cache",
            to: "browser",
            label: "answer",
            step: 3,
            motion: { kind: "draw", at: 0.15, dur: 0.9 },
          },
        ],
      },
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
            {
              t: "shape",
              shape: "line",
              at: [20, 62],
              to: [280, 62],
              tone: "muted",
              weight: 2,
              step: 1,
            },
            {
              t: "shape",
              shape: "rect",
              at: [150, 32],
              w: 180,
              h: 24,
              tone: 1,
              alpha: 0.18,
              step: 2,
            },
            { t: "text", text: "fresh", at: [96, 32], small: true, step: 2 },
            { t: "text", text: "stale", at: [216, 32], small: true, step: 3 },
            { t: "text", text: "0s", at: [20, 80], small: true, step: 1 },
            { t: "text", text: "ttl", at: [150, 80], small: true, step: 2 },
            { t: "text", text: "now", at: [280, 80], small: true, step: 3 },
            {
              t: "dot",
              id: "expiry",
              tone: 5,
              at: [150, 62],
              step: 3,
              motion: { kind: "pulse", period: 1.2 },
            },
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
