# DB Papers agent contract

## Outcome

Maintain a reader-first archive of database papers, complete Chinese translations, and direct reading-value ratings. Keep per-paper metadata minimal, use verifiable evidence, and never invent missing facts.

## Evidence and canonical storage

Do not confuse the place where a value is stored with the evidence that justifies
it. Resolve conflicts only within the same information type:

| Information | Evidence source | Canonical storage |
| --- | --- | --- |
| Paper content, numbers, formulas, and citations | The acquired original paper | `source.pdf` |
| Paper ID and primary area | The scoped ingest/classification decision | Directory path |
| Title, authors, year, and source URL | Paper first page or a reliable original-paper entry | `paper.yaml` |
| Assigned topics | The paper's core question plus `config/taxonomy.yaml` definitions | `paper.yaml` |
| Reading status | Lifecycle rules plus current files, policy, and current review outcome | `paper.yaml` |
| Rating | `source.pdf` and the evidence required by the rating workflow | `paper.yaml` |
| Page policy, per-paper exceptions, and skip reasons | Project policy and explicit user authorization | `config/policy.yaml` |
| Controlled areas and topics | Maintainer-approved taxonomy definitions | `config/taxonomy.yaml` |
| Current publication version | Current Git tree plus required gates | The exact Git commit |
| Review findings and reviewer identity | The actual PDF review | PR, commit, or task report |
| Config schemas and controlled codes | Maintainer-approved executable contract | `scripts/project_config.py` |
| Operation scope and write authority | The user's current request | The current request and the Autonomy section below |
| Current procedures | Maintainer-approved workflow | Active documents under `docs/` |
| Superseded policy and detailed review history | Prior committed states | Git history |

User scope controls what may be changed; it does not override facts stated by the paper.
Review findings are claims to verify, not source evidence. Before changing paper
content, the editor must inspect the cited source passage directly; resolve
conflicting readings and choose the review scope using `docs/workflows/review.md`.

## Task routing

Read the listed documents when entering the relevant task or stage. Follow necessary
cross-references for the decision at hand; do not preload later stages or reread
unchanged documents already in context. End-to-end work follows the stage routes
below without stopping for a new approval at each handoff.

| Task | Required documents |
| --- | --- |
| Add or recover a source paper | `docs/workflows/ingest.md`, `docs/workflows/metadata.md` |
| Classify or enrich reading metadata | `docs/workflows/metadata.md` |
| Score a paper's reading value | `docs/workflows/rating.md` |
| Create or repair a translation draft | `docs/workflows/translate.md`, `docs/workflows/metadata.md`, `docs/translation-policy.md` |
| Complete one newly added paper end to end | Follow the ingest, translate, review, and rating routes as each stage begins |
| Record a page-limit exception or a policy skip | `docs/workflows/maintain.md`, `docs/workflows/metadata.md` |
| Coordinate a Codex translation or authorized historical-repair batch with direct subagents | `docs/workflows/batch-translate.md`, `docs/workflows/review.md`, `docs/translation-policy.md` |
| Audit/review a translation (read-only by default) | `docs/workflows/review.md`, `docs/translation-policy.md` |
| Review-and-repair or mark a translation ready (explicit write authorization) | `docs/workflows/review.md`, `docs/translation-policy.md` |
| Change required metadata fields | `docs/workflows/maintain.md`, `docs/workflows/metadata.md` |
| Change rating structure | `docs/workflows/maintain.md`, `docs/workflows/rating.md` |
| Repair portable-math syntax in named translations | `docs/portable-math-maintainers.md` |
| Change formula rules, validators, or safe fixers | `docs/workflows/maintain.md`, `docs/portable-math-maintainers.md` |
| Change AI instructions, workflows, CI, or release flow | `docs/workflows/maintain.md` |
| Change taxonomy, scripts, generated catalog, or maintainer environment | `docs/workflows/maintain.md` |

## Rule ownership and document updates

Each rule has one authoritative document below. Task routing determines what to
read; this table determines where to write. The user's current scope and explicit
instructions take precedence; an owning document cannot expand that authority.

| Rule type | Authoritative document |
| --- | --- |
| Task routing, evidence/storage boundaries, autonomy, and repository-wide gate selection | `AGENTS.md` |
| Translation fidelity, completeness, reader-visible structure, and author-facing math syntax | `docs/translation-policy.md` |
| Draft creation, frontmatter, pre-review checks, and translation handoff | `docs/workflows/translate.md` |
| Review scope, finding severity/acceptance, reviewer independence, and post-fix verification | `docs/workflows/review.md` |
| Metadata fields, classification application, lifecycle states, and transition ownership | `docs/workflows/metadata.md` |
| Source acquisition and identity/readability verification | `docs/workflows/ingest.md` |
| Rating evidence, criteria, and calculation | `docs/workflows/rating.md` |
| Multi-agent coordination, checkpoints, and batch closure/integration | `docs/workflows/batch-translate.md` |
| Document maintenance procedure, validator design, environment, CI, and release implementation | `docs/workflows/maintain.md` |
| Math tool profiles, platform diagnostics, safe fixers, and migrations | `docs/portable-math-maintainers.md` |

Before adding guidance, locate the existing rule and its owner. Merge or refine
that rule there; do not append the same requirement to every role document.
Other documents may state the local action or gate timing and link to the owning
section, but must not redefine its criteria or exceptions. Necessary entry-point
summaries stay short. When several concerns change, split them by ownership and
update only affected references. Consolidate existing duplicates in the same edit.
Resolve conflicting copies at the owner, then correct the callers instead of
adding another exception in each document.

A new finding does not automatically require a new rule: if the rule already
covers it, keep the incident evidence in the task report/PR. Add a reusable example
only when it clarifies a distinct decision boundary. Do not create a new document
when an existing owner fits. Check caller links and representative task scenarios
using the maintenance workflow before finishing a documentation change.

## Global invariants

- One paper lives at `papers/<primary-area>/<paper-id>/`; the path supplies the paper ID and primary area.
- `paper.yaml` follows the contract in `docs/workflows/metadata.md`; topics are an unordered set drawn only from `config/taxonomy.yaml`.
- File names are fixed: `source.pdf`, `translation.md`, and optional `assets/`.
- Do not infer missing authors, publication years, paper content, experimental results, or citations.
- Ratings follow `docs/workflows/rating.md` and measure the paper, not its translation or availability.
- Full processing of a newly added paper includes rating after the translation is reviewed and ready; do not call the paper complete while its rating is missing unless the evidence gap is reported as a blocker.
- Do not translate a missing PDF or a PDF over the configured page limit without an explicit user override. Translation work detects and stops on this condition; maintain owns the matching policy record and `source_only <-> skipped` transition.
- Do not regenerate a reviewed translation merely to change wording; make evidence-backed, scoped repairs.
- Default review scope is newly added papers, changed reader content, and papers named by concrete new evidence. Do not start a repository-wide content re-review or bulk historical rewrite unless the user's current request explicitly authorizes that scope.
- Preserve complete references, formulas, tables, algorithms, code, and semantically necessary figures. Whole-page screenshots and QA residue do not belong in the reading path.
- Preserve unrelated user changes and ignored review artifacts.

## Autonomy

For audit/review, explanation, diagnosis, rule design, or planning, inspect and report without modifying papers. Full processing of a newly added paper may write its evidence-backed `rating` after the translation review; rating an existing paper still requires an explicitly named scope.

Only `review-and-repair`, `mark translated`, or another explicit change authorization may edit a reviewed paper or its status. Repository-wide non-destructive checks do not authorize repository-wide content review or edits. Repair only papers identified by concrete findings within the authorized scope, and ask before expanding to a historical re-review.

For change, build, fix, translate, rate, or archive requests, make in-scope local edits and run non-destructive validation. Infer the intended outcome from the current request and conversation, make reasonable implementation choices, and continue until the authorized outcome is complete or a concrete blocker prevents it. Do not stop at a plan or at an intermediate workflow handoff.

Explicit authorization remains valid within its stated scope across workflow stages and turns. Do not request it again or require a separate Issue to repeat it. Ask before external publication, destructive cleanup, paid acquisition, or material scope expansion only when that action is not already authorized. Before requesting a missing approval, complete the independent work already authorized so the user can review a concrete result. Missing source evidence, page-limit exceptions, and repository or CI access restrictions remain real boundaries; do not infer permission or paper facts to bypass them.

For every repository change, authorization to integrate or publish also covers
routine cleanup of that task's obsolete branches and worktrees after integration.
Complete the [post-merge cleanup](docs/workflows/maintain.md#合并后自动收尾)
autonomously as part of delivery; do not request cleanup approval again. Explicit
retention instructions and other tasks' ongoing work take precedence.

Apply the user's explicit scope and authorization before generic workflow or skill guidance. If a document would require a pause, first check whether its condition applies and whether authorization already exists. When a pause is still necessary, identify the exact file and instruction, explain the unresolved blocker, and continue independent in-scope work where possible.

## Commands

```bash
make validate       # fast metadata, status/file, and translation-structure checks
make deep-validate  # full PDF, listing, image, reference, and coverage audit
make source-check PAPER_ID=<paper-id>  # source identity and readability gate
make paper-preflight PAPER_ID=<paper-id>  # one translation before independent review
make paper-check PAPER_ID=<paper-id>  # scoped deep gate for one paper during a parallel batch
make catalog        # regenerate CATALOG.md from paper.yaml files
make site-check     # build and verify the reader-facing Pages artifact
make site-refresh   # regenerate the isolated local preview
make site-test      # site-check plus Chromium reader interaction tests
make check          # fast submission gate and generated-file check
make deep-check DEEP_REASON=<reason>  # check superset with full repository audit
make math-check-files FILES='papers/<area>/<paper-id>/translation.md'  # scoped math gate
make diff-check     # whitespace gate including untracked translation files
make bootstrap      # prepare an independent maintainer environment in this worktree
make bootstrap-site # prepare an independent site-build environment in this worktree
make batch-close-check BATCH_MANIFEST=tmp/batches/<id>.yaml  # final clean-HEAD batch gate
```

Before finishing an ordinary integrated change, run `make check` and `make diff-check`. Run `make deep-check DEEP_REASON=<reason>` **instead of** `make check` only when a dependency, policy, or workflow change affects paper-content interpretation, publication semantics, or global-validator behavior, or when the user explicitly requests a full audit. Allowed reasons are `content-semantics`, `publication-semantics`, `validator-semantics`, and `full-audit`. Pages, documentation, packaging, and release-flow changes that do not affect those semantics use `make check`. Then run `make diff-check`.
Changes to the site generator, theme, or Pages workflow also run `make site-check`.

Batch roles, per-paper gate timing, and clean-HEAD closure follow `docs/workflows/batch-translate.md`; ordinary translation batches do not run `make deep-check`.

Run the required gates once on the final candidate. For paper changes, regenerate the catalog and run repository gates at delivery or an explicit checkpoint, skipping intermediate workflow handoffs. During editing, use scoped checks for the affected behavior; repeat a passed gate only when its inputs change, it fails, or concrete evidence requires it. `site-test` includes `site-check`; `deep-check` includes `check` coverage; batch closure supplies its final repository gates. Status-change checks and required CI checks remain mandatory. Do not add tests that merely restate low-impact documentation or configuration edits.

For publication, follow the minimal release procedure in `docs/workflows/maintain.md`. Report success after the merge SHA's default-branch check, Pages deployment, and CI production verification pass; reuse those results instead of rerunning them locally.

A full mechanical check does not authorize a repository-wide content review or rewrite. Report the affected paper IDs and keep repairs within the authorized scope. If a required tool or source is unavailable, state exactly which check was not run and why.

## Completion report

Lead with the outcome. Include applicable changed paper IDs or project files, final ratings, validation results, and unresolved evidence gaps. Use `translated` only when the current revision has completed review and passes the required gates; choose every other status from the lifecycle table in `docs/workflows/metadata.md`.

For integrated changes, include the cleanup result and any retained resources with
their concrete reason; distinguish publication success from incomplete cleanup.

Keep progress updates, task reports, and maintenance explanations concise and concrete. Use lists or tables when they clarify parallel items; avoid stock phrases and repeated summaries. These communication preferences do not apply to paper translation: preserve the source's structure, voice, detail, and qualifications under `docs/translation-policy.md`.
