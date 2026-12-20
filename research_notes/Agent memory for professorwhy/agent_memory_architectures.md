# Agent Memory Architectures and Implementation Patterns (as of late 2026)

## What are the main memory types and architectures (working/context, episodic, semantic, procedural; short-term vs long-term; user/profile; knowledge graphs)?

### Takeaway
The field converges on a layered model: in-context working memory (prompt/memory blocks), out-of-context long-term stores (vector recall, archival search), and structured knowledge (temporal knowledge graphs, linked notes). LangMem codifies the semantic/episodic/procedural split; Letta codifies the in-context/out-of-context split; Zep/Graphiti codifies the temporal knowledge-graph layer. Most production systems still implement only "extract → store → retrieve" and treat consolidation as secondary.

### Cited Findings
- **Semantic memory** = facts/knowledge, stored either as searchable collections of individual records or as a schema-bound profile updated in place; **episodic memory** = past experiences (context, reasoning, action, result) kept as learning examples; **procedural memory** = system behavior/prompt rules revised by prompt optimizers — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- LangMem distinguishes **conscious/hot-path** formation (written during the interaction, immediate but adds latency) from **subconscious/background** formation (LLM reflects after the conversation or during inactivity, described as supporting higher recall) — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- LangMem recall combines **similarity, importance, and memory "strength" based on recency and frequency** — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- **Letta** splits memory into in-context **memory blocks** (structured, labeled sections pinned to the system prompt; fields: label, description, value, character limit) and out-of-context **archival memory** (vector DB, semantic search via tool) and **conversation history** (DB, searchable, messages displaced from context remain retrievable) — [Letta memory architecture reference](https://github.com/letta-ai/skills/blob/main/letta/agent-development/references/memory-architecture.md); [Letta docs: Memory](https://docs.letta.com/guides/agents/memory)
- Letta memory blocks can be attached/detached and the **same block can be shared by multiple agents** — [Letta docs: Memory](https://docs.letta.com/guides/agents/memory)
- A source-level analysis lists Letta's four memory types as **Core, Message, Archival (pgvector), Recall** — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- **MemGPT** uses OS-inspired "virtual context management," moving data between fast and slow memory tiers and using interrupts to manage control flow — [MemGPT, arXiv:2310.08560](https://arxiv.org/abs/2310.08560)
- **Zep/Graphiti** uses a three-tier temporally aware graph: **episode subgraph** (raw, non-lossy messages/text/JSON with reference timestamp), **semantic entity subgraph** (resolved entities and relationships), and **community subgraph** (clusters of strongly connected entities with summaries) — [Zep paper, arXiv:2501.13956](https://arxiv.org/html/2501.13956v1)
- **A-Mem** applies the Zettelkasten method: new memories become structured notes with contextual descriptions, keywords, and tags, linked to historical memories; adding a new memory can trigger "memory evolution" that updates existing notes' attributes — [A-Mem, arXiv:2502.12110](https://arxiv.org/abs/2502.12110)
- **Hindsight** uses four typed facts: world, experience, opinion (with confidence scores), and observation (background-synthesized) — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- **EverMemOS** uses seven memory types, each with its own extractor, storage path, and retrieval strategy — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- **Anthropic's memory tool** uses a file-based memory directory (`/memories`) with just-in-time retrieval: the model writes files and reads them back on demand rather than loading everything up front — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- **OpenAI ChatGPT** (2026) combines user-visible **saved memories** (written during conversation, tend to go stale) with **reference chat history** synthesized in the background ("dreaming") from past conversations — [OpenAI: Dreaming](https://openai.com/index/chatgpt-memory-dreaming/)

### Inferences
- The working-memory layer is the scarce resource: every system optimizes what gets pinned in-context (Letta blocks, LangMem profiles, Anthropic memory files) vs. fetched on demand (archival/vector search, graph search).
- Knowledge graphs are the only structure that handles temporal validity and multi-hop relations well, but they add an LLM-heavy write path; vector-only memory is cheaper but loses provenance and contradiction handling.
- "User/profile memory" is usually modeled as a small schema-bound in-context document (LangMem profile, Letta person block, ChatGPT saved memories), not as a retrieval problem.

### Gaps
- No reliable source found quantifying how often each memory type is actually used in production apps; the taxonomy is conceptual, not usage data.
- OpenAI Agents SDK / Responses API long-term memory primitives were not covered in fetched sources (gap).
- The 2024 survey [arXiv:2404.13501](https://arxiv.org/abs/2404.13501) abstract confirms a memory-module design/evaluation review exists, but its detailed taxonomy was not extractable from the abstract page.

## How do leading systems/frameworks work (Mem0, Letta/MemGPT, Zep/Graphiti, LangMem/LangGraph, Cognee, OpenAI/Anthropic, vector-DB + RAG hybrids)?

### Takeaway
Mem0 is the lightest LLM-managed fact store (extract + ADD/UPDATE/DELETE/NOOP reconcile against vector store, optional graph). Zep/Graphiti is the most sophisticated temporal graph (bi-temporal edges, edge invalidation, hybrid BM25+vector+BFS retrieval). Letta makes the agent edit its own blocks and archives via tools. LangMem is a library of memory managers over LangGraph's `BaseStore`. Cognee is a document→knowledge-graph pipeline. Anthropic ships a client-side file tool; OpenAI runs background consolidation. Measured costs vary ~10–100x in token/latency terms across these designs.

### Cited Findings

**Mem0**
- Pipeline: extraction phase takes message pair plus rolling summary and recent context (m'=10) and LLM-extracts salient memories; update phase retrieves top s=10 semantically similar existing memories and applies **ADD / UPDATE / DELETE / NOOP** via tool call — [Mem0, arXiv:2504.19413](https://arxiv.org/abs/2504.19413)
- Graph variant Mem0^g adds entity extraction and relationship extraction with conflict detection, using gpt-4o-mini as inference engine — [Mem0, arXiv:2504.19413](https://arxiv.org/abs/2504.19413)
- LOCOMO results: Mem0 66.88% LLM-as-judge overall, 1,764 retrieved tokens, total p50 0.708s / p95 1.440s, search p50 0.148s / p95 0.200s; Mem0^g 68.44%, 3,616 tokens, total p95 2.590s; full-context baseline uses 26,031 tokens — [Mem0, arXiv:2504.19413](https://arxiv.org/abs/2504.19413); [alphaXiv summary](https://www.alphaxiv.org/abs/2504.19413)
- Abstract claims 26% relative improvement over OpenAI memory, 91% lower p95 latency, and >90% token savings — [Mem0, arXiv:2504.19413](https://arxiv.org/abs/2504.19413)
- Source-level critique: two LLM calls per `add()`; no schema, no provenance link from fact back to conversation; updates overwrite prior versions (SQLite changelog not used in retrieval); integrations with 19 vector stores, 15 LLM providers, 10 embedding providers — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)

**Zep / Graphiti**
- Bi-temporal model: `t_valid`/`t_invalid` (when a fact was true in the world) and `t'created`/`t'expired` (when the system ingested/invalidated it); on a temporally overlapping contradiction, the old edge's `t_invalid` is set to the new edge's `t_valid`, and "Graphiti consistently prioritizes new information" — [Zep paper](https://arxiv.org/html/2501.13956v1)
- Old facts are **invalidated, not deleted**, preserving history — [Graphiti GitHub](https://github.com/getzep/graphiti)
- Entity resolution: extraction sees current message + prior n=4 messages, speaker always extracted; names embedded (1024-dim), candidates from cosine + full-text, LLM resolution prompt; edge dedup constrained to same entity pairs; writes use predefined Cypher queries — [Zep paper](https://arxiv.org/html/2501.13956v1)
- Communities built with incremental label propagation (periodic full refresh needed), map-reduce summaries — [Zep paper](https://arxiv.org/html/2501.13956v1)
- Retrieval: cosine similarity + Okapi BM25 + breadth-first graph search, reranked with RRF, MMR, episode-mentions, node-distance, or cross-encoder LLM — [Zep paper](https://arxiv.org/html/2501.13956v1); README cites 16 search recipes and hybrid search — [Graphiti GitHub](https://github.com/getzep/graphiti)
- Benchmarks: DMR 94.8% (gpt-4-turbo) vs MemGPT 93.4% and full-context 94.4%; LongMemEval with gpt-4o-mini 63.8% vs full-context 55.4%, latency 3.20s vs 31.3s, context ~1.6k vs ~115k tokens; with gpt-4o 71.2% vs 60.2% and 2.58s vs 28.9s; regression on single-session-assistant (94.6%→80.4% with gpt-4o) — [Zep paper](https://arxiv.org/html/2501.13956v1)
- Authors themselves argue DMR is weak (conversations fit in context, single-turn fact retrieval); MemGPT could not be run on LongMemEval without a message-history ingestion path — [Zep paper](https://arxiv.org/html/2501.13956v1)
- Cost: at least 3 + N LLM calls per episode, 8+ for a typical five-edge episode; high-volume real-time streaming not feasible — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- Supported stores: Neo4j 5.26, FalkorDB, Amazon Neptune, Relate; claims sub-second Graphiti latency and sub-200ms Zep latency at scale; README says neither Graphiti nor Zep is a turnkey agent-memory product — [Graphiti GitHub](https://github.com/getzep/graphiti)

**Letta / MemGPT**
- Agent edits its own core memory with `memory_insert`, `memory_replace`, `memory_rethink`; archival memory is a vector DB (not auto-populated from context overflow) accessed via `archival_memory_search` / `archival_memory_insert`; conversation history via `conversation_search` with date/role/query filters — [Letta memory architecture reference](https://github.com/letta-ai/skills/blob/main/letta/agent-development/references/memory-architecture.md)
- Infrastructure: PostgreSQL with optimistic locking, ACID transactions, versioned blocks with edit history, plus MemFS (markdown files with git-backed versioning); a sleep-time agent runs `memory_rethink` to rewrite blocks (consolidation-like) — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- Limitations: no entity extraction, knowledge graph, or contradiction detection; memory quality scales with agent judgment — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)

**LangMem / LangGraph**
- `create_memory_manager` (stateless extract + reconcile: insert, update, consolidate, invalidate, delete), `create_memory_store_manager` (auto-persists into LangGraph `BaseStore`), `create_manage_memory_tool` / `create_search_memory_tool`, `create_thread_extractor`, `ReflectionExecutor` (deferred background reflection) — [LangMem source `__init__.py`](https://github.com/langchain-ai/langmem/blob/103dbd0c9e11eefd652e792bd4597aece8de2456/src/langmem/__init__.py); [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- Storage: `BaseStore` namespaces (hierarchical segmentation, template variables from config), vector index (e.g. `InMemoryStore(index={"dims":1536,"embed":"openai:text-embedding-3-small"})`), semantic search + metadata filtering — [LangMem semantic example](https://github.com/langchain-ai/langmem/blob/103dbd0c9e11eefd652e792bd4597aece8de2456/src/langmem/graphs/semantic.py); [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- Extraction tradeoff explicitly framed: over-extraction lowers precision, under-extraction lowers recall — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)

**Cognee**
- API: `add()` (ingest) → `cognify()` (build graph) → `search()` (query); stores across relational (SQLite/PostgreSQL), graph (Kuzu default or Neo4j), and vector (LanceDB or PGVector); typed entities/relations; 12 search strategies; composable tasks — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- Limitations: each chunk processed independently (no cross-chunk context), string-based dedup `uuid5(name.lower())` so "Apple Inc" and "Apple" become separate entities, no temporal model — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)

**OpenAI / Anthropic**
- OpenAI "dreaming": background process learns across many conversations and synthesizes a memory state; auto-revises stale memories (e.g. "going to Singapore in July" becomes "went in July 2026"); Dreaming V3 cut compute for Free users roughly 5x; users can review a summary, correct/dismiss details, and toggle saved memories / reference chat history / Pulse suggestions; internals (model, storage, consolidation schedule) undisclosed — [OpenAI: Dreaming](https://openai.com/index/chatgpt-memory-dreaming/)
- Anthropic memory tool (`memory_20250818`): client-side; Claude requests operations and the app executes them; commands `view`, `create`, `str_replace`, `insert`, `delete`, `rename`; the API auto-injects a system instruction to view `/memories` before starting work and "ASSUME INTERRUPTION"; pairs with context editing and compaction; ZDR-eligible; available on all Claude 4+ models — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)

**Vector-DB + RAG hybrids**
- Hybrid retrieval is standard in graph systems: Graphiti fuses BM25 + embeddings + BFS; Hindsight runs four parallel retrievals (semantic, BM25, graph spreading activation, temporal) fused with Reciprocal Rank Fusion and a cross-encoder reranker on a single PostgreSQL + pgvector deployment — [synix.dev: Agent Memory Systems](https://synix.dev/articles/agent-memory-systems/)
- LongMemEval frames memory QA as three stages — indexing, retrieval, reading — with optimizations session decomposition, fact-augmented key expansion, and time-aware query expansion — [LongMemEval, arXiv:2410.10813](https://arxiv.org/abs/2410.10813)
- Zep paper argues static-document RAG is insufficient for dynamic, cross-session knowledge — [Zep paper](https://arxiv.org/html/2501.13956v1)

### Inferences
- Cost/latency ordering from published numbers: Mem0 vector-only (1.76k tokens, ~0.7–1.4s total) < Mem0^g (3.6k tokens, ~2.6s p95) < Graphiti (≥3+N LLM calls per episode, though retrieval is sub-second) — different stages dominate (write vs read).
- For read-heavy chat with modest write volume, the write-side LLM cost of Graphiti/Cognee is amortized; for high-volume streaming writes it is prohibitive.
- The "hybrid" that matters most is not vector+keyword but vector+keyword+graph traversal+temporal filter; RRF + cross-encoder rerank is the common fusion pattern.

### Gaps
- No public 2025–2026 benchmark directly comparing Mem0, Zep, Letta, LangMem, and Cognee under identical prompts/hardware; each vendor reports its own numbers on LOCOMO/DMR/LongMemEval.
- No authoritative published latency/cost figures for OpenAI's dreaming pipeline or Anthropic's memory tool.
- "Conflict resolution" in vector-only systems (Mem0, LangMem) is LLM-judgment-based; no source quantifies contradiction-detection error rates.

## What are best practices for memory extraction, deduplication, consolidation/forgetting, user control, and privacy/security?

### Takeaway
Extraction should be explicit about the precision/recall tradeoff and use typed schemas; dedup needs both deterministic matching and LLM adjudication for entities; consolidation is best run in the background (dreaming, sleep-time, reflection); forgetting should be explicit (invalidate, expire, selective forgetting) rather than silent overwrite. Security must treat memory as an attack surface: validate writes, isolate tenants, restrict paths, strip sensitive data, and never let persistent memory act as trusted instructions.

### Cited Findings
- **Extraction**: Mem0 extracts then reconciles each fact against top-10 similar memories with ADD/UPDATE/DELETE/NOOP — [Mem0 paper](https://arxiv.org/abs/2504.19413); LangMem managers do insert/update/consolidate/invalidate/delete and warn over-extraction lowers precision while under-extraction lowers recall — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/); LangMem supports typed schemas (e.g. `PreferenceMemory`) and schema-bound profiles — [LangMem semantic example](https://github.com/langchain-ai/langmem/blob/103dbd0c9e11eefd652e792bd4597aece8de2456/src/langmem/graphs/semantic.py)
- **Deduplication**: Graphiti uses two-phase entity resolution — deterministic matching (exact, then MinHash/Jaccard with entropy filter) then an LLM pass for ambiguous cases; edge dedup is constrained to the same entity pair — [synix.dev](https://synix.dev/articles/agent-memory-systems/); [Zep paper](https://arxiv.org/html/2501.13956v1); Cognee's pure string dedup (`uuid5(name.lower())`) is cited as a failure mode — [synix.dev](https://synix.dev/articles/agent-memory-systems/)
- **Temporal validity / invalidation**: Graphiti invalidates superseded edges instead of deleting, keeping both current and historical truth — [Graphiti GitHub](https://github.com/getzep/graphiti); Zep paper sets old edge `t_invalid` to new `t_valid` — [Zep paper](https://arxiv.org/html/2501.13956v1)
- **Consolidation**: OpenAI dreaming runs background curation/synthesis — [OpenAI: Dreaming](https://openai.com/index/chatgpt-memory-dreaming/); Letta sleep-time agent rewrites blocks via `memory_rethink` — [synix.dev](https://synix.dev/articles/agent-memory-systems/); LangMem supports background reflection (`ReflectionExecutor`, subconscious formation) — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/); Hindsight synthesizes background `observation` facts — [synix.dev](https://synix.dev/articles/agent-memory-systems/); A-Mem's memory evolution updates existing notes on new writes — [A-Mem, arXiv:2502.12110](https://arxiv.org/abs/2502.12110)
- **Forgetting/decay**: LangMem strength combines recency and frequency — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/); Anthropic recommends periodically deleting memory files not accessed in a long time — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool); MemoryAgentBench lists "selective forgetting" as one of four required competencies — [MemoryAgentBench, arXiv:2507.05257](https://arxiv.org/abs/2507.05257); OpenAI dreaming auto-revises stale memories — [OpenAI: Dreaming](https://openai.com/index/chatgpt-memory-dreaming/)
- **User control**: ChatGPT exposes memory toggles (saved memories, reference chat history, Pulse), a reviewable memory summary, and correct/dismiss controls — [OpenAI: Dreaming](https://openai.com/index/chatgpt-memory-dreaming/); Anthropic's memory is client-side so the application owns storage, deletion, and retention — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- **Security — memory poisoning**: OWASP Top 10 for Agentic Applications includes **ASI06: Memory & Context Poisoning**; the key issue is persistence — attacker-controlled content retained in memory is later treated as legitimate guidance across sessions — [OWASP GenAI: Memory Is a Feature. It Is Also an Attack Surface](https://genai.owasp.org/2026/05/13/memory-is-a-feature-it-is-also-an-attack-surface/)
- Cisco "MemoryTrap" research on Claude Code: a normal workflow (clone repo, approve dependency install) carried a payload into persistent memory, global hooks config, and the system prompt; Claude Code v2.1.50 removed user memories from the system prompt as a fix — [OWASP GenAI](https://genai.owasp.org/2026/05/13/memory-is-a-feature-it-is-also-an-attack-surface/)
- A systematic memory-poisoning study identifies four memory-write channels, nine structural weaknesses, and six attack classes, and introduces MPBench; agents that write and retrieve memory more aggressively are more exploitable; existing prompt-injection defenses are insufficient for memory poisoning — [From Untrusted Input to Trusted Memory, arXiv:2606.04329](https://arxiv.org/abs/2606.04329)
- **Implementation safeguards (Anthropic)**: validate every path starts with `/memories` and resolves inside it (block `../`, URL-encoded traversal); strip sensitive data before writing; cap file sizes and view output; expire unused files; the model usually refuses to write sensitive info but apps should enforce it — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- **Tenant isolation**: Anthropic says to map the `/memories` prefix onto a per-user directory or database keys — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool); Hyperspell (managed) uses scoped user tokens and an independent test found user-token memories invisible to app-level searches — [synix.dev](https://synix.dev/articles/agent-memory-systems/)

### Inferences
- Memory should be treated as untrusted data on read, not as instructions: separating "memory content" from "system prompt" (the Claude Code v2.1.50 fix) is the concrete architectural pattern.
- Invalidation-not-deletion plus temporal fields is the safest default for user-facing facts: it gives auditability and lets stale facts be filtered rather than silently lost.
- Consolidation in the background avoids chat latency but introduces a staleness window; hot-path writes are needed for explicit "remember this" requests.
- No source in this review provides a formal "decay schedule" (e.g., half-life formulas); decay is typically recency/frequency weighting or TTL-based expiration.

### Gaps
- No standardized tenant-isolation guidance specific to vector stores/graph DBs (RLS, namespace partitioning) was found beyond the per-user directory/token patterns above.
- Concrete measured effectiveness of defenses (e.g., write-time classifiers) against MPBench attacks was not in the accessible abstract.

## How should memory systems be evaluated (accuracy, retrieval quality, staleness, token cost)?

### Takeaway
Use task-level QA benchmarks (LOCOMO, LongMemEval, DMR) plus incremental multi-turn competency benchmarks (MemoryAgentBench); report accuracy by question category, plus latency p50/p95 and retrieved-context tokens. LongMemEval's knowledge-update category is the closest thing to a staleness test; "selective forgetting" is explicitly named as an under-tested competency.

### Cited Findings
- **LOCOMO**: conversations average ~300 turns / ~9K tokens over up to 35 sessions; tasks are question answering, event summarization, and multi-modal dialogue generation; long-context and RAG methods still "substantially lag behind human performance" — [LoCoMo, arXiv:2402.17753](https://arxiv.org/abs/2402.17753); Mem0 reports LOCOMO by four categories (single-hop, temporal, multi-hop, open-domain) with LLM-as-a-judge — [Mem0 paper](https://arxiv.org/abs/2504.19413)
- **LongMemEval** (ICLR 2025): 500 curated questions; five abilities — information extraction, multi-session reasoning, temporal reasoning, knowledge updates, abstention; commercial assistants and long-context LLMs showed a 30% accuracy drop on extended interactions — [LongMemEval, arXiv:2410.10813](https://arxiv.org/abs/2410.10813)
- Zep's LongMemEval breakdown reports per-category results including knowledge-update 78.2%→83.3% (gpt-4o) and a regression in single-session-assistant — [Zep paper](https://arxiv.org/html/2501.13956v1)
- **DMR**: 500 conversations of ~60 messages each; Zep authors argue it is weak because conversations fit in context windows and questions are single-turn fact retrieval — [Zep paper](https://arxiv.org/html/2501.13956v1)
- **MemoryAgentBench**: evaluates four competencies — accurate retrieval, test-time learning, long-range understanding, selective forgetting — in an incremental multi-turn format; current approaches (context systems, RAG, agents with external memory) fall short of mastering all four — [MemoryAgentBench, arXiv:2507.05257](https://arxiv.org/abs/2507.05257)
- **Cost/latency metrics**: Mem0 reports memory tokens (1,764 vs 26,031 full context), search p50/p95, total p50/p95, and LLM-as-judge accuracy — [Mem0 paper](https://arxiv.org/abs/2504.19413); Zep reports average context tokens (~1.6k vs ~115k), latency and latency IQR — [Zep paper](https://arxiv.org/html/2501.13956v1)
- Newer benchmarks exist for 2026: LongMemEval-V2 ("Evaluating Long-Term Agent Memory Toward Experienced Colleagues") [arXiv:2605.12493](https://arxiv.org/abs/2605.12493) and Locomo-Plus (ACL 2026) [ACL Anthology](https://aclanthology.org/2026.acl-long.1150/) — titles/metadata only; details not reviewed.

### Inferences
- A practical eval harness should report: (a) accuracy per ability (especially knowledge-update and abstention), (b) p95 latency and token count of injected memory, (c) write-side cost per turn (LLM calls), and (d) a forgetting test (delete a fact, verify it no longer influences answers).
- Benchmarks are self-reported and not directly comparable across vendors; a small app should build its own 50–200 item regression set from real user questions instead of trusting vendor LOCOMO/DMR numbers.

### Gaps
- No standard metric for "staleness" beyond LongMemEval's knowledge-update category; no widely adopted precision/recall metric for extracted memories vs ground-truth facts.
- Details of LongMemEval-V2 and Locomo-Plus were not fetched.

## Which patterns are simplest and most effective for a small app vs when to adopt a framework?

### Takeaway
For a small app: a typed in-context profile (memory blocks or a JSON/markdown file) plus a simple vector store of extracted facts, written on explicit "remember" signals and consolidated in a background job, covers most needs at the lowest cost and with full user control. Adopt Mem0/LangMem when you want extraction/reconciliation plumbing; adopt Letta when you want agent-managed memory with durable transactional storage; adopt Zep/Graphiti only when temporal validity, contradictions, or entity relationships are core to the product.

### Cited Findings
- Anthropic's memory tool needs no server-side memory service: the app implements six file commands against per-user storage, and memory is "entirely in your application" — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Anthropic recommends a deliberate file layout (progress log, feature checklist, reference to init script) and updating at end of session — a minimal pattern for multi-session continuity — [Anthropic memory tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Mem0 is described as the simplest of eight systems (two LLM calls per add), with the lowest adoption friction (19 vector stores, 15 LLM providers) but no schema, no provenance, and overwrite-in-place updates — [synix.dev](https://synix.dev/articles/agent-memory-systems/)
- LangMem's core API "can be used with any storage system and within any Agent framework" and integrates natively with LangGraph's `BaseStore` — [LangChain: LangMem SDK launch](https://www.langchain.com/blog/langmem-sdk-launch)
- Letta provides strong infrastructure (PostgreSQL ACID, optimistic locking, versioned blocks, git-backed MemFS) but no entity extraction, graph, or contradiction detection — [synix.dev](https://synix.dev/articles/agent-memory-systems/)
- Graphiti costs ≥3 + N LLM calls per episode and 8+ for a typical five-edge episode; the author states high-volume real-time streaming is not feasible — [synix.dev](https://synix.dev/articles/agent-memory-systems/)
- Cognee requires three stores (relational + graph + vector) and processes chunks independently — [synix.dev](https://synix.dev/articles/agent-memory-systems/)
- The source-level analysis concludes no system does both transactional infrastructure and knowledge construction well, and that consolidation/synthesis is underexplored and poorly evaluated — [synix.dev](https://synix.dev/articles/agent-memory-systems/)
- OpenAI's own trajectory went from explicit saved memories to background synthesis ("dreaming") — suggesting background consolidation is the scalable pattern once conversation volume is high — [OpenAI: Dreaming](https://openai.com/index/chatgpt-memory-dreaming/)

### Inferences
- Recommended ladder for a small app: (1) explicit user-profile block in the prompt, (2) memory-write tool restricted to explicit signals + dedup by normalized key, (3) nightly/background consolidation summarizing and pruning, (4) vector search over past sessions, (5) graph/temporal layer only if the product asks "what changed / when" or needs entity relations.
- A managed framework becomes worth it when you need multi-provider vector stores, reconciliation semantics (ADD/UPDATE/DELETE), or a graph; until then the extraction prompt + a table is the smallest thing that works.
- Because memory is an attack surface, a small app should keep memory content out of the system-prompt trust level and scope every read/write by user id.

### Gaps
- No source gives adoption or failure-rate data for small teams using these frameworks; the small-vs-framework guidance is an inference from architecture and cost evidence, not a published benchmark.
