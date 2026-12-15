// ponytail: seeded roadmaps until the backend drafts them per project
export type RoadmapStep = { id: string; title: string; body: string };

type RoadmapSeed = Omit<RoadmapStep, "id">;

const GENERIC: RoadmapSeed[] = [
  {
    title: "The core idea",
    body: "What it is, in one sentence you could repeat to someone else.",
  },
  {
    title: "Why it works",
    body: "The mechanism underneath, and the assumption it rests on.",
  },
  {
    title: "A worked example",
    body: "One case carried start to finish, with the reasoning spoken out loud.",
  },
  {
    title: "Where it breaks",
    body: "The edge cases and the shortcuts that stop being true.",
  },
  {
    title: "Check yourself",
    body: "A short quiz that only asks what the path already covered.",
  },
];

const SEEDED: Record<string, RoadmapSeed[]> = {
  photosynthesis: [
    {
      title: "Light in, sugar out",
      body: "Plants turn light, water, and carbon dioxide into sugar and oxygen.",
    },
    {
      title: "The two stages",
      body: "Light reactions make energy carriers; the Calvin cycle spends them.",
    },
    {
      title: "Light reactions",
      body: "Chlorophyll splits water, releases oxygen, and charges ATP and NADPH.",
    },
    {
      title: "The Calvin cycle",
      body: "RuBisCO fixes carbon dioxide into a three-carbon sugar building block.",
    },
    {
      title: "Why leaves are green",
      body: "Chlorophyll absorbs red and blue light and reflects the green it cannot use.",
    },
    {
      title: "Limits and tradeoffs",
      body: "Heat, drought, and low carbon dioxide each throttle the rate of sugar made.",
    },
    {
      title: "Check yourself",
      body: "Trace one carbon atom from the air into a sugar molecule, out loud.",
    },
  ],
  "tcp handshakes": [
    {
      title: "Why a handshake",
      body: "Both sides must agree on sequence numbers before data can be trusted.",
    },
    {
      title: "SYN",
      body: "The client picks an initial sequence number and asks to open a connection.",
    },
    {
      title: "SYN-ACK",
      body: "The server acknowledges that number and offers its own.",
    },
    {
      title: "ACK",
      body: "The client acknowledges the server's number; the connection is open.",
    },
    {
      title: "What each side now knows",
      body: "Each direction has a sequence baseline, so loss and reordering are detectable.",
    },
    {
      title: "Where it breaks",
      body: "SYN floods, half-open sockets, and middleboxes that rewrite sequence numbers.",
    },
    {
      title: "Check yourself",
      body: "Say which packet a dropped ACK leaves half-open, and who retries it.",
    },
  ],
  "bayes' theorem": [
    {
      title: "The core idea",
      body: "A belief after evidence is the prior belief times how well the evidence fits.",
    },
    {
      title: "Prior and posterior",
      body: "What you believed before, and what you should believe after seeing data.",
    },
    {
      title: "The likelihood",
      body: "How probable the evidence is if the hypothesis is true, versus if it is false.",
    },
    {
      title: "The medical test",
      body: "A 99% accurate test for a rare disease still mostly returns false positives.",
    },
    {
      title: "Base rates do the work",
      body: "Rarity of the condition dominates the result far more than test accuracy.",
    },
    {
      title: "Where it breaks",
      body: "Garbage priors, dependent evidence counted twice, and answers read as certainty.",
    },
    {
      title: "Check yourself",
      body: "Compute the posterior for a 1-in-1000 condition with a 95% sensitive test.",
    },
  ],
  "understand dns": [
    {
      title: "Names to numbers",
      body: "DNS maps a name people can read to an address machines can route to.",
    },
    {
      title: "The resolver",
      body: "Your machine asks a resolver, which walks the hierarchy on your behalf.",
    },
    {
      title: "Root, TLD, authoritative",
      body: "Each level points one step closer until the authoritative server answers.",
    },
    {
      title: "Caching and TTL",
      body: "Every answer carries a lifetime, and every layer along the way stores it.",
    },
    {
      title: "Records that matter",
      body: "A and AAAA give addresses; CNAME aliases; MX and TXT point elsewhere.",
    },
    {
      title: "Where it breaks",
      body: "Stale cache, split-horizon views, and slow negative answers for typos.",
    },
    {
      title: "Check yourself",
      body: "Trace what happens when a cached TTL expires mid-session.",
    },
  ],
  "fractions, properly": [
    {
      title: "Parts of a whole",
      body: "A fraction is a count of equal pieces, and the whole must be named.",
    },
    {
      title: "Equivalent fractions",
      body: "Multiplying top and bottom by the same number renames the same amount.",
    },
    {
      title: "Comparing",
      body: "Common denominators turn comparison into comparing counts of the same piece.",
    },
    {
      title: "Adding and subtracting",
      body: "Pieces must match before counts can combine; then only the top changes.",
    },
    {
      title: "Multiplying",
      body: "A fraction of a fraction multiplies, which is why the denominators multiply.",
    },
    {
      title: "Where it breaks",
      body: "Adding denominators, cancelling across a plus sign, and mixed numbers.",
    },
    {
      title: "Check yourself",
      body: "Explain why 1/2 + 1/3 is not 2/5, using pieces of the same size.",
    },
  ],
};

export function roadmapFor(topic: string): RoadmapStep[] {
  const steps = SEEDED[topic.trim().toLowerCase()] ?? GENERIC;
  return steps.map((step, index) => ({ id: `step-${index + 1}`, ...step }));
}
