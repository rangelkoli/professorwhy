import { KnowledgeGraph } from "@/components/knowledge-graph";
import { RoadmapMap } from "@/components/roadmap-map";

import { graphFixture, projectFixture } from "../graph-fixture";

export default function GraphsQa() {
  return (
    <main className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 p-6">
      <h1 className="sr-only">Graph QA fixtures</h1>
      <section className="min-w-0">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Roadmap</h2>
        <RoadmapMap project={projectFixture} />
      </section>
      <section className="min-w-0">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Concept map</h2>
        <KnowledgeGraph
          projectId={projectFixture.id}
          topicId="step-4"
          topicTitle="Caching and TTL"
          graph={graphFixture}
        />
      </section>
      <section className="min-w-0">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">No lesson yet</h2>
        <KnowledgeGraph
          projectId={projectFixture.id}
          topicId="step-5"
          topicTitle="Records that matter"
          graph="no-lesson"
        />
      </section>
      <section className="min-w-0">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Error</h2>
        <KnowledgeGraph
          projectId={projectFixture.id}
          topicId="step-4"
          topicTitle="Caching and TTL"
          graph="error"
        />
      </section>
    </main>
  );
}
