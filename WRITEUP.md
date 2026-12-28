# Write-Up

ClearCheck is a lightweight internal operations tool for collecting evidence (screenshots, audit logs, receipts, acknowledgements), reviewing submissions, tracking flagged/risky items, and managing follow-ups.

## Why I built it this way

Rather than treating this as a generic checklist app, I organized both the backend and UI around the three problems in the brief:

1. **Reviews take too long.** Most of a reviewer's time goes to opening attachments, checking if required fields were filled out, and hunting through logs. ClearCheck runs a pre-screen pass when evidence is submitted — checking completeness, duplicate file hashes, prior-cycle variance, and suspicious log lines — and surfaces that right beside an inline viewer. For clearing the queue quickly, there's keyboard triage (`J`/`K` to move, `A` approve, `F` flag, `R` request changes), reusable feedback snippets, and batch approval for low-risk complete items.
2. **Checks need conditional, multi-step reviews.** Routine low-risk items shouldn't drag through Security and Finance every time, while risky or high-value ones need escalation. Each check has ordered stages with optional rule groups (`amount`, `vendorTier`, `riskLevel`, `containsPii`, `isOverdue`, etc.) plus dynamic approver overrides by department. Because conditional rules are easy to misconfigure, the builder includes a live simulator right next to the form so check owners can test scenarios before saving.
3. **People wear two hats.** Hard global roles like "Admin" vs "Submitter" break down as soon as an engineering manager has to submit their own access audit while also reviewing policy acknowledgements. Here, roles are scoped to each check and workflow step. Everything lands in one **My Inbox** view tagged clearly as `REVIEW`, `SUBMIT`, or `FOLLOW-UP`, and separation of duties prevents anyone from approving their own submission even if they're normally the reviewer for that step.

## Key decisions and trade-offs

**SQLite via Node's built-in `node:sqlite`**
- *Options:* in-memory mock data, `better-sqlite3`, Postgres, or `node:sqlite`.
- *Choice:* `node:sqlite` (`DatabaseSync`). I wanted real relational persistence across restarts without forcing anyone running the repo to compile native addons or spin up Docker/Postgres.
- *Trade-off:* `node:sqlite` is still experimental in Node and requires Node 22.5+ (I tested on `v25.2.1`). In a real deployment, I'd swap `server/src/db/database.ts` for Postgres with Drizzle or Prisma.

**Deterministic pre-screening instead of calling an LLM**
- *Options:* live LLM API call, deterministic rule-based checks, or a hybrid pipeline.
- *Choice:* Deterministic rules in `server/src/engine/preScreenEngine.ts`. It's fast, repeatable, easy to unit-test, and runs cleanly offline with no API keys required.
- *Trade-off:* It won't catch subtle semantic issues in free-form documents the way a model could. Keeping it behind a clean module boundary makes it straightforward to plug in OCR or LLM extraction later while leaving hard policy checks deterministic.

**A small JSON rule engine shared by runtime and preview**
- *Options:* hardcoded `if/else` routing per check, a pure JSON rule engine, or a full workflow engine like Temporal.
- *Choice:* A pure function (`resolveWorkflowSteps` in `server/src/engine/routingEngine.ts`) that takes check steps, submission context, and users, and returns active vs. skipped stages with reasons.
- *Trade-off:* It handles sequential stages well, not parallel branches or quorum approvals. The big upside is simplicity and zero drift — the Live Routing Simulator calls the exact same server function (`POST /api/checks/simulate-routing`) that actual submissions use.

**Local disk storage + SHA-256 hashes in SQLite**
- *Options:* base64 blobs in SQLite, local `data/uploads/` folder with hashes in SQLite, or S3.
- *Choice:* Local disk with metadata and SHA-256 checksums in SQLite. That keeps the database light, supports real file uploads and inline previews, and enables duplicate-evidence detection out of the box. In production this maps directly to presigned S3/GCS URLs.

**Persona switcher instead of auth**
- *Options:* full login/session auth vs. a header persona switcher.
- *Choice:* A persona switcher across 5 seeded users so anyone reviewing the prototype can flip between dual-role users and verify separation of duties in seconds.

## Assumptions

- **Single internal org:** All seeded users belong to one company with six departments (`Engineering`, `Finance`, `Security`, `Operations`, `People`, `Product`).
- **Sequential steps:** Stages run in order (Step 1, Step 2, Step 3), skipping any stage whose conditions don't match.
- **Strict self-review block:** A submitter cannot approve, flag, or request changes on their own submission. When a step resolves to the submitter, the router falls back to the step's fallback reviewer (or the user's backup reviewer / another check owner) and logs a `sod_rerouted` audit event.
- **Additive risk scoring:** Pre-screen scores are clamped to `0–100` (`<22` low, `22–44` medium, `45–69` high, `70+` critical) to sort the review queue and trigger escalations.
- **Generated sample assets:** Pre-seeded screenshots, receipts, and docs are generated as SVGs on first boot so previews work immediately with no external asset dependencies.

## What I would build next

- **OCR and LLM-assisted extraction:** Pull `amount`, `vendorName`, dates, and signature presence from uploaded PDFs/images to pre-fill forms and catch mismatches against metadata.
- **Parallel stages and quorum rules:** Support things like "2 of 3 Finance reviewers" or parallel Legal + Security review at the same step.
- **Reminders and Slack workflows:** Automated nudges for overdue items and SLA deadlines, plus quick acknowledgement submissions directly from Slack.
- **Tighter authorization and multi-tenancy:** Replace the persona switcher with SSO (SAML/OIDC), move to tenant-scoped Postgres tables, and enforce step-level reviewer membership (`actorId` in `activeStep.approverIds`) on every review endpoint — right now the backend strictly blocks self-review (`403`), while step membership is filtered in the UI.
- **Exportable audit packs:** One-click quarterly ZIP/PDF export containing approved evidence, SHA-256 checksums, matched routing rules, and review history.
