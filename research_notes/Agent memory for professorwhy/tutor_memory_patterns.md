# Memory and Knowledge Management Patterns for AI Tutoring/Learning Applications (as of 2026)

## 1. What constitutes a learner model in intelligent tutoring systems and AI tutors?

### Takeaway
A learner model is a dynamic, evolving representation of the learner's knowledge state, misconceptions, goals, preferences, pacing, and affective/engagement state, maintained alongside the domain model and tutoring/pedagogical module. In 2025–2026 LLM-based systems this is increasingly implemented as a structured "learner profile + memory + knowledge-tracing state" rather than a single mastery score.

### Cited Findings
- Classical ITS architecture consists of a domain model (expert knowledge, rules/ontologies), a student model that "continuously monitors learners' progress, adapting to their cognitive and affective states," and a tutoring/pedagogical component — [A Comprehensive Review of AI-based Intelligent Tutoring Systems (arXiv 2507.18882)](https://arxiv.org/html/2507.18882v1)
- The learner model is "a dynamic representation that tracks individual students' knowledge states, misconceptions, and learning preferences" — [Intelligent Tutoring Systems chapter (Deep Science Research)](https://deepscienceresearch.com/dsr/catalog/download/101/390/949?inline=1)
- Student models in AI-based tutoring systems "maintain an evolving estimate of the learner's knowledge, skills, and affective state, using Bayesian methods" — [AI-Based Intelligent Tutoring Systems (Emergent Mind)](https://www.emergentmind.com/topics/ai-based-tutoring-systems)
- The 2026 survey of LLM-based ITS identifies four learner-profiling tasks now handled by LLMs: (1) knowledge tracing over interaction history, (2) student profiling of cognitive/affective states (engagement, confusion, personality) inferred from natural language, (3) student simulation (simulating learner thought processes/responses), and (4) intent recognition (underlying goals from queries) — [LLM-Based Intelligent Tutoring Systems: A Survey (IJCAI 2026)](https://ijcai.org/proceedings/2026/875)
- ITS effectiveness varies with learner factors such as prior knowledge, cognitive load, gender, and developmental stage; lower-performing students often benefit more from scaffolded tailoring — [A systematic review of AI-driven ITS in K-12 education (PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12078640/)
- Self-regulated learning models decompose studying into phases and areas (Winne & Hadwin's COPES: Conditions, Operations, Products, Evaluations, Standards) that a tutor can prompt and observe — [A Review of Self-Regulated Learning: Six Models and Four Directions for Research (Frontiers in Psychology, 2017)](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2017.00422/full); [A Theoretical Review of Winne and Hadwin's Model of SRL (Review of Educational Research)](https://doi.org/10.3102/003465430303953)
- Affective states during complex learning are dynamic and short-lived; confusion can be productive when resolved but detrimental when unresolved — [Dynamics of affective states during complex learning (D'Mello & Graesser, Learning and Instruction 2012)](https://eric.ed.gov/?id=EJ950444); [The half-life of cognitive-affective states during complex learning (Cognition & Emotion 2012)](https://doi.org/10.1080/02699931.2011.613668)
- A 2025–2026 system (IntelliCode) models a "centralized, versioned learner state" tracking mastery, misconceptions, review timing, and engagement, with a single-writer policy across six agents (skill assessment, learner profiling, hinting, curriculum selection, spaced repetition, engagement monitoring) — [IntelliCode (arXiv 2512.18669)](https://arxiv.org/abs/2512.18669)
- A 2025 tutoring framework models persona (structured proficiency profile), event memory of prior learning interactions, and a continuous forgetting curve combined with knowledge tracing to update mastery — [Teaching According to Students' Aptitude (arXiv 2511.15163)](https://arxiv.org/abs/2511.15163)

### Inferences
- For a project-based tutor app (professorwhy), the learner model should be split into: (a) per-concept mastery with uncertainty and evidence count; (b) a misconception list per concept with status (active/resolved); (c) an explicit preferences/profile record (goals, pace, explanation style, interests); (d) episodic session summaries per project/lesson; (e) lightweight engagement signals (session length, hints used, retries, idle). Keep affect as low-confidence, ephemeral signals, not durable labels.
- "Knowledge state" should be scoped to the project's concept graph (roadmap/lesson objectives), not a global scalar, so mastery maps and review sessions share one source of truth.

### Gaps
- No source found giving a consensus, standardized schema for an LLM-tutor learner model (fields, types, update rules); current 2025–2026 systems each define their own.
- Quantitative evidence on how much affect inference improves outcomes in LLM tutors was not found in the sources reviewed.

---

## 2. How do systems track mastery and misconceptions over time?

### Takeaway
Three families coexist: Bayesian/knowledge-graph tracing (BKT and variants, explicit and interpretable), deep-learning knowledge tracing (higher accuracy, less transparent), and spaced-repetition memory models (half-life/FSRS) that model forgetting per item. 2025–2026 work fuses LLM dialogue inference with these structured trackers and with misconception detection.

### Cited Findings
- Knowledge tracing is categorized into traditional methods (Bayesian knowledge tracing and factor models) and deep-learning methods (recurrent, memory, attention, graph approaches) — [Knowledge Tracing: A Survey (ACM Computing Surveys)](https://dl.acm.org/doi/10.1145/3569576)
- Bayesian knowledge tracing (BKT) models each skill as a hidden Markov process with parameters for initial knowledge, learning/transition, guess, and slip probabilities; variants add forgetting (P(F)) and dynamic Bayesian networks over knowledge-component hierarchies — [A Survey of Knowledge Tracing: Models, Variants, and Applications (Liu et al., 2024)](http://staff.ustc.edu.cn/~qiliuql/files/Publications/ShuanghongTLT2024.pdf)
- Fairness concerns exist for BKT across learner groups (e.g., math learners of different reading profiles) — [Fairness of Bayesian Knowledge Tracing for Math Learners (EDM 2025)](https://educationaldatamining.org/EDM2025/proceedings/2025.EDM.long-papers.158/index.html)
- Deep-learning KT reviews and tooling report mastery modeling from interaction history as the core task — [Deep Learning Based Knowledge Tracing: A Review, a Tool and... (IEEE TKDE 2025)](https://www.computer.org/csdl/journal/tk/2025/08/10933562/25d58Psv8Fa)
- LLM-based tutoring now does knowledge tracing directly over tutor–student dialogues — [Exploring Knowledge Tracing in Tutor-Student Dialogues using LLMs (arXiv 2409.16490)](https://arxiv.org/abs/2409.16490); [TutorLLM: Customizing Learning Recommendations with Knowledge Tracing and RAG (arXiv 2502.15709)](https://arxiv.org/abs/2502.15709)
- Spaced repetition: Duolingo's half-life regression estimates recall probability p = 2^(−Δ/h) where h is a learned per-learner-word half-life h = 2^(Θ·x), fit by minimizing prediction loss over practice history; evaluated on 12M+ practice sessions, MAE 0.13 (~half of Leitner baseline), with A/B lifts of 9.5% daily retention for practice sessions, 1.7% for lessons, 12% overall activity — [How we learn how you learn (Duolingo Blog)](https://blog.duolingo.com/how-we-learn-how-you-learn/); [A Trainable Spaced Repetition Model for Language Learning (ACL 2016)](https://aclanthology.org/P16-1174.pdf)
- Newer work revisits half-life regression for explainable, personalized spaced repetition in Duolingo — [Revisiting Half-Life Regression (PMLR 2026)](https://proceedings.mlr.press/v339/ilidio26a.html)
- FSRS (Free Spaced Repetition Scheduler) models three values per card — difficulty, stability, and retrievability — and is an open-source scheduler widely used in 2026 — [Spaced repetition with FSRS: a practical 2026 guide](https://www.vortixy.net/blog/spaced-repetition-fsrs-2026); [FSRS background (Anki forums)](https://forums.ankiweb.net/t/how-to-use-the-next-generation-spaced-repetition-algorithm-fsrs-on-anki/25415/25)
- Misconception detection is an active 2025 research area: retrieval-augmented prompting to identify student mistakes in tutor dialogue (BEA 2025 shared task), automated discovery of misconceptions in student code (McMining), modeling incorrect student thinking ("MISTAKEs"), retrieval-guided multi-stage misconception detection (MiRAGE), stepwise verification and remediation of student reasoning errors, and mining student–AI chat logs for knowledge-gap detection — [NeuralNexus BEA 2025](https://arxiv.org/abs/2506.10627); [McMining](https://arxiv.org/abs/2510.08827); [MISTAKEs](https://arxiv.org/abs/2510.11502); [MiRAGE](https://arxiv.org/abs/2511.01182); [Stepwise Verification and Remediation](https://arxiv.org/abs/2407.09136); [Mining the Gold](https://arxiv.org/html/2512.22404)
- Personalized tutoring combining persona + event memory + forgetting-curve knowledge tracing reports better learning outcomes and more adaptive behavior than baselines, though the abstract reports no numbers — [arXiv 2511.15163](https://arxiv.org/abs/2511.15163)

### Inferences
- Practical pattern: keep a per-concept record {mastery p, uncertainty/confidence, evidence_count, last_reviewed, next_due, decay_rate, misconceptions[]} and update it only from graded evidence (correct/incorrect with hints-used flag), not from mere exposure. Weight evidence by independence (hinted or retried answers count less), use a Bayesian/log-odds update with slip/guess allowances, and decay toward prior with time since last evidence.
- For professorwhy review sessions, FSRS-style scheduling on concepts/flashcards generated from lessons is a better fit than fixed intervals; mastery maps can render the same per-concept state with uncertainty bands when evidence is thin.
- Misconception entries should carry evidence (quote/session link), status, and resolution evidence, and be created only when the tutor diagnoses a specific wrong mental model — never as a generic "struggles with X" label from one bad answer.

### Gaps
- No reliable numbers found for misconception-detection accuracy in live LLM tutors (search returned abstracts only; the shared-task paper's F1 was not retrieved).
- Comparative head-to-head evidence between BKT-style and FSRS-style models for conceptual (non-factual) learning in LLM tutors was not found.

---

## 3. What memory should be explicit vs inferred? How to avoid overfitting to a single session or wrong inference?

### Takeaway
Treat learner-declared facts (goals, preferences, interests) as explicit and user-editable; treat everything the system infers (mastery, misconceptions, affect, preferences from behavior) as probabilistic, evidence-backed, revisable, and decaying. Separate short-lived session context from durable profile memory, and gate promotions with repeated evidence.

### Cited Findings
- Khanmigo Interests is opt-in: Khanmigo identifies topics a learner is enthusiastic about from chat history, saves them to enrich later sessions, and learners can add, edit, delete individual interests, or disable the feature entirely in Settings; parents can view children's interests and chat history — [New! Personalized AI Learning with Khanmigo Interests (Khan Academy Blog)](https://blog.khanacademy.org/new-khanmigo-interests/)
- Khanmigo chat history is viewable by learners and by parents (transparency via history access) — [How do I view my Khanmigo chat history?](https://support.khanacademy.org/hc/en-us/articles/13982846291725-How-do-I-view-my-Khanmigo-chat-history); [How do I view my child's Khanmigo chat history?](https://support.khanacademy.org/hc/en-us/articles/14394854880909-How-do-I-view-my-child-s-Khanmigo-chat-history)
- Memory systems in LLM agents commonly extract salient facts from conversations into a persistent store, consolidate/update them (add, update, delete) and retrieve relevant ones per query, rather than relying on raw transcript replay — [Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory (arXiv 2504.19413)](https://arxiv.org/abs/2504.19413)
- Long-term conversational memory evaluation (LoCoMo) tests recall across long multi-session dialogues — [Evaluating Very Long-Term Conversational Memory of LLM Agents (arXiv 2402.17753)](https://arxiv.org/abs/2402.17753)
- In knowledge tracing, a single observation does not equal mastery: BKT explicitly models guess and slip probabilities, i.e., correct answers can occur without mastery and errors can occur with mastery — [A Survey of Knowledge Tracing (Liu et al., 2024)](http://staff.ustc.edu.cn/~qiliuql/files/Publications/ShuanghongTLT2024.pdf)
- A 2025 system records "event memory" of prior interactions separately from a structured "persona" proficiency profile, with forgetting applied to mastery — [arXiv 2511.15163](https://arxiv.org/abs/2511.15163)
- A dynamic learner memory graph system (LOOM) infers changing learner needs from recent LLM chats plus a graph linking concepts and knowledge gaps; in a 10-participant formative study, participants valued relevance to recent activity and gap surfacing but wanted "more consistency and control" — [LOOM (arXiv 2511.21037)](https://arxiv.org/abs/2511.21037)
- Self-regulated learning theory separates conditions/operations/products/evaluations/standards, implying learner-reported goals and standards should be captured explicitly rather than guessed — [Frontiers in Psychology review](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2017.00422/full)

### Inferences
- Three-tier memory for professorwhy: (1) Explicit profile — user-confirmed goals, preferences, interests, accessibility needs (edited only by user or with confirmation); (2) Inferred model — mastery, misconceptions, pace, engagement, each with confidence and evidence_count; (3) Episodic — per-session summaries scoped to project/lesson/whiteboard, auto-expiring into summaries.
- Anti-overfitting rules: require ≥2 independent evidence events before writing a durable inference; never persist affect/motivation as a durable trait; timestamp and decay every inferred item; cap the weight of any single session; distinguish "hinted/retried" from "unassisted" correctness; let the learner confirm or reject any inferred fact (a "remembered about you" panel).
- Promote an inferred preference to explicit only after user confirmation; if the learner contradicts an inferred fact, overwrite immediately and lower the prior for that inference source.

### Gaps
- No empirical source found quantifying false-inference rates of LLM tutors' long-term memory in real deployments.
- No standard policy found for evidence thresholds before persisting inferred learner traits.

---

## 4. How to combine episodic session memory, semantic learner profile, and domain knowledge graph for retrieval into tutor prompts?

### Takeaway
Use a three-store retrieval: always-inject a compact semantic profile (goals, preferences, current project/lesson), retrieve relevant domain-graph nodes (concepts, prerequisites, misconceptions) tied to the current lesson/problem, and retrieve a few relevant episodic summaries (recent sessions, whiteboard artifacts) by similarity/recency; keep the injected memory small, attributed, and confidence-tagged.

### Cited Findings
- LLM-based ITS architecture pairs a domain model (structured curriculum, ontologies, rules, chain-of-thought solution paths) with LLM learner profiling — [LLM-Based Intelligent Tutoring Systems: A Survey (IJCAI 2026)](https://ijcai.org/proceedings/2026/875)
- Knowledge tracing + retrieval-augmented generation is used to customize learning recommendations — [TutorLLM (arXiv 2502.15709)](https://arxiv.org/abs/2502.15709)
- Retrieval-augmented prompting improves mistake identification in tutor dialogue — [NeuralNexus BEA 2025](https://arxiv.org/abs/2506.10627)
- Dynamic learner memory graph linking related concepts and knowledge gaps, built from recent chats via conversation summarization and topic planning, supports graph-based progress tracking — [LOOM (arXiv 2511.21037)](https://arxiv.org/abs/2511.21037)
- Memory layers for agents extract and store salient facts and retrieve relevant memories per query instead of replaying full history; evaluation uses long-conversation benchmarks (LoCoMo, LongMemEval, BEAM) — [Mem0 (arXiv 2504.19413)](https://arxiv.org/abs/2504.19413); [Mem0 Research benchmarks](https://mem0.ai/research); [LoCoMo](https://arxiv.org/abs/2402.17753)
- A centralized versioned learner state shared across tutoring agents (with single-writer updates) avoids conflicting memory writes — [IntelliCode (arXiv 2512.18669)](https://arxiv.org/abs/2512.18669)
- In Duolingo, per-learner-word half-lives drive skill strength meters and identify weakest items for practice — i.e., retrieval for practice selection is driven by the memory model — [Duolingo Blog](https://blog.duolingo.com/how-we-learn-how-you-learn/)

### Inferences
- Prompt assembly for professorwhy: (a) pinned profile block (~150–300 tokens: goals, explicit preferences, project scope, pacing); (b) "current concept neighborhood" from the project's knowledge graph (concept, prerequisites, known misconceptions, mastery with confidence); (c) top-k episodic hits from this project (last session summary, relevant whiteboard/review notes) filtered by concept/similarity and recency; (d) review-due concepts for the session opener. Tag every memory item with source (explicit/inferred) and confidence so the model can hedge ("last time you found X tricky — want to revisit?").
- Use the graph to expand retrieval: when the learner asks about concept C, pull C's prerequisites and any active misconceptions on them, not just C.
- Keep write and read paths separate: tutor turns write evidence to an event log; a background job (or post-session hook) summarizes the session and updates mastery/misconception/graph state. Avoid letting the chat model directly overwrite structured mastery.

### Gaps
- No published ablation found measuring the effect of each memory component (profile vs episodic vs graph) on tutoring quality or token cost.
- No standard benchmark exists for "tutor memory" specifically; LoCoMo/LongMemEval are general conversational-memory benchmarks.

---

## 5. What privacy, consent, transparency, and user-control practices matter for learner data?

### Takeaway
For minors, US law now imposes specific retention limits, written retention policies, and (per state law) bans on using student data for AI training. Best practice: data minimization, purpose limitation, opt-in inferred-memory features, visible/editable/deletable memory, parental visibility for minors, no training on student data, and defined retention windows.

### Cited Findings
- Amended COPPA Rule (16 CFR 312.10): operators must retain children's personal information only "as long as is reasonably necessary" for the collection purpose, may not retain it indefinitely, must delete it with reasonable security measures when no longer necessary, and must maintain a written data retention policy stating purposes, business need, and deletion timeframe, provided in the online notice — [16 CFR § 312.10 (Cornell LII)](https://www.law.cornell.edu/cfr/text/16/312.10); [eCFR 16 CFR Part 312](https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312)
- Amended COPPA rule took effect June 23, 2025, with a 365-day grace period; compliance deadline April 22, 2026 — [What the Amended COPPA Rule Means for Data Retention Practices (Fenwick)](https://www.fenwick.com/insights/publications/what-the-amended-coppa-rule-means-for-data-retention-practices); [COPPA's Amended Rule Is Now in Full Effect (Finnegan)](https://www.finnegan.com/en/insights/articles/coppas-amended-rule-is-now-in-full-effect-what-operators-need-to-know.html)
- The 2025 COPPA Rule expanded "personal information" to include biometric data (facial recognition, fingerprints, voiceprints) and added a prohibition on indefinite retention and mandatory annual cybersecurity assessments; COPPA covers children under 13 — [FTC Updates COPPA Rule (National Law Review)](https://natlawreview.com/article/ftc-finalizes-long-awaited-updates-childrens-privacy-rule); [FERPA, COPPA, and State Privacy Laws for K-12 (EduLegit)](https://edulegit.com/blog/ferpa-coppa-state-privacy-laws-k12-compliance-guide/)
- FERPA protects education records with PII at all grade levels; schools must sign formal vendor contracts (school official agreements) and cannot rely on teacher click-wrap agreements; vendor use of student data for marketing or AI training can violate FERPA/COPPA/state law — [EduLegit compliance guide](https://edulegit.com/blog/ferpa-coppa-state-privacy-laws-k12-compliance-guide/)
- California AB 1159 (2025) bans student data for AI training across the data supply chain, with a private right of action; California AG obtained a $5.1M settlement with Illuminate Education in November 2025 over student data protection failures — [EduLegit](https://edulegit.com/blog/ferpa-coppa-state-privacy-laws-k12-compliance-guide/)
- Transparency/control exemplar: Khanmigo Interests is opt-in, editable/deletable per item, and fully disableable in Settings; parents can view children's interests and chat history — [Khan Academy Blog](https://blog.khanacademy.org/new-khanmigo-interests/)
- LOOM study participants asked for "more consistency and control" over what the memory system remembered — [LOOM (arXiv 2511.21037)](https://arxiv.org/abs/2511.21037)

### Inferences
- For professorwhy: store only what tutoring needs; keep raw transcripts separate from structured learner model with short retention for raw logs and longer, summarized retention for the model; publish a retention policy; give a "what we remember" screen with per-item edit/delete and per-feature opt-in (especially inferred interests); export/delete account; do not send learner data to model providers with training enabled; add an age/minor flag and parental visibility if under-13 users are possible. Note: legal specifics vary by jurisdiction; this is high-level, not legal advice.

### Gaps
- No source reviewed directly covering EU AI Act high-risk education obligations or GDPR for AI tutors; FERPA/COPPA/state-law summary rests on secondary law-firm/compliance sources.
- No source found on specific consent UX patterns for tutor memory beyond Khanmigo's feature page.

---

## 6. Practical implementation patterns and evaluation metrics for tutor memory

### Takeaway
Implement memory as: event log → post-session extraction/consolidation → structured learner state (mastery, misconceptions, profile) + episodic summaries + knowledge graph; read side assembles a bounded, confidence-tagged prompt context. Evaluate both memory quality (retrieval/recall, false-memory rate) and learning outcomes (knowledge-tracing AUC/ACC/RMSE, retention/recall at delay, learning gains, calibration).

### Cited Findings
- Production pattern: extract salient memories from conversations, consolidate via add/update/delete, retrieve relevant memories per query; benchmarks include LoCoMo, LongMemEval, BEAM — [Mem0 (arXiv 2504.19413)](https://arxiv.org/abs/2504.19413); [Mem0 Research](https://mem0.ai/research)
- Multi-agent tutoring pattern: centralized, versioned learner state with single-writer policy; agents update mastery, misconceptions, review timing, engagement; validated on simulated learners (qualitative: stable state updates, improved task success with graduated hints) — [IntelliCode (arXiv 2512.18669)](https://arxiv.org/abs/2512.18669)
- Knowledge tracing models are evaluated on predicting future student performance from interaction history; standard metrics in the KT literature are prediction accuracy (AUC/ACC) and error (RMSE) — [Knowledge Tracing: A Survey (ACM Computing Surveys)](https://dl.acm.org/doi/10.1145/3569576); [Deep Learning Based Knowledge Tracing review (IEEE TKDE 2025)](https://www.computer.org/csdl/journal/tk/2025/08/10933562/25d58Psv8Fa)
- Duolingo evaluates its memory model by prediction error (MAE 0.13) on recall probability and downstream A/B retention lifts (9.5% practice, 1.7% lessons, 12% overall) — [Duolingo Blog](https://blog.duolingo.com/how-we-learn-how-you-learn/)
- Misconception/knowledge-gap detection from dialogue is evaluated as a classification/identification task on tutor-student dialogue and chat logs — [BEA 2025 shared task](https://arxiv.org/abs/2506.10627); [Mining the Gold (arXiv 2512.22404)](https://arxiv.org/html/2512.22404)
- Simulated learners are used to validate tutoring-system state updates — [IntelliCode](https://arxiv.org/abs/2512.18669); [The Imperfect Learner: memory-based student simulation](https://arxiv.org/abs/2511.05903); [Simulating Human-Like Learning Dynamics with LLM-Empowered Agents](https://arxiv.org/html/2508.05622)

### Inferences
- Minimum viable memory for professorwhy: (1) `concept` table with prerequisites (knowledge graph from project roadmap/lesson objectives); (2) `mastery_evidence` event log (concept_id, correct, hints_used, source: lesson/review/whiteboard, timestamp); (3) derived `mastery_state` (p_mastery, confidence, last_seen, next_due via FSRS-style scheduler); (4) `misconception` records with evidence and status; (5) `learner_profile` (explicit prefs + inferred tags with confidence); (6) `session_summary` per project/lesson/review session. This maps directly onto professorwhy's existing projects, lessons, whiteboard, review sessions, and mastery maps.
- Evaluation plan: offline — prediction AUC/MAE of next-answer correctness from mastery_state; retrieval precision of memory recall in held-out sessions; false-memory audit (sample of stored inferences judged by the learner or rubric); online — delayed retention on review sessions, hint usage, time-to-mastery, learning gains pre/post, learner edits/deletions of memory as a trust signal, and token cost of injected context.
- Avoid putting raw inferred affect in prompts as fact; pass as a soft hint with confidence and let the tutor ask.

### Gaps
- No standardized metric suite or public benchmark specifically for LLM tutor memory was found; evaluation must borrow from KT literature and general memory benchmarks.
- No source found on the optimal size/composition of the memory context window for tutor prompts.
