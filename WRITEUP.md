# Design Write-Up: Decisions, Trade-offs, Assumptions & Next Steps

## 1. Product Thinking Before Code
Instead of building a generic CRUD checklist app, I anchored the architecture around the three friction points called out in the assignment:
1. **Reviewer fatigue** → Reviewers shouldn't spend 5+ minutes opening attachments just to realize a field is missing or an audit log contains a warning. ClearCheck pushes automated pre-screening, prior-cycle diffs, highlighted log lines, keyboard triage (`J`/`K`/`A`/`F`/`R`), canned templates, and batch approval for low-risk submissions to the front.
2. **Rigid single-step approvals** → Check owners need workflows that stay lightweight for routine items and automatically escalate when risk, spend, PII, or lateness changes. ClearCheck models workflow stages as ordered rules evaluated against submission context, with an interactive **Live Routing Simulator** so owners can test rules before rolling them out.
3. **Dual-role confusion** → Real employees submit evidence for some checks and review others. Global roles ("Admin" vs "User") break down immediately here. ClearCheck scopes roles **per check and per workflow step**, presents a single **Unified Inbox** with unmistakable `SUBMIT` / `REVIEW` / `FOLLOW-UP` pills, and enforces **Separation of Duties (SoD)** with automatic fallback rerouting.

---

## 2. Architecture & Key Engineering Choices (Options Considered)

| Decision | Options Considered | Choice & Why |
| --- | --- | --- |
| **Database** | (a) In-memory mock array, (b) `better-sqlite3`, (c) Postgres, (d) Node built-in `node:sqlite` | **Chose `node:sqlite` (`DatabaseSync`).** Gives real SQL schema, foreign keys, WAL durability, and full persistence across restarts with **zero native compilation issues** or external DB setup on Node 22.5+/25. Trade-off: `node:sqlite` is still marked experimental in Node, so for production I'd migrate the repository layer (`server/src/db/database.ts`) to PostgreSQL (via Drizzle or Prisma). |
| **Pre-Screening Intelligence** | (a) Call an external LLM API, (b) Deterministic rule-based engine, (c) Hybrid pipeline | **Chose a deterministic rule-based engine** (`preScreenEngine.ts`) for the prototype. It is instant, 100% reproducible, unit-testable, requires zero API keys for evaluators, and cleanly isolates where an LLM/OCR layer plugs in later (e.g., extracting invoice amounts from PDFs or summarizing long log files). |
| **Workflow Rule Engine** | (a) Hardcoded `if/else` per check, (b) JSON rule DSL evaluated by pure function, (c) External BPMN engine (Temporal/Camunda) | **Chose a pure JSON rule DSL engine** (`routingEngine.ts`). Keeps the backend and Live Routing Simulator backed by the exact same evaluation code, stays easy to read/extend, and avoids heavyweight workflow infrastructure for an internal ops tool. |
| **Evidence Storage** | (a) Base64 blobs in DB, (b) Local disk `data/uploads/` + metadata/hash in SQLite, (c) S3 | **Chose local disk + SQLite SHA-256 metadata.** Keeps the DB small, enables real file uploads + instant browser preview + duplicate checksum detection, and maps cleanly to S3/GCS presigned URLs in production. |
| **Authentication / Roles** | (a) Full password/OAuth login, (b) Header persona switcher | **Chose a persona switcher** so evaluators can immediately verify dual-role behavior and Separation of Duties across 5 realistic users without juggling logins. Production would swap this for SSO (SAML/OIDC) while keeping the exact same per-check role & SoD model. |

---

## 3. Explicit Assumptions
- **Internal single-tenant org**: All seeded users belong to one organization with departments (`Engineering`, `Finance`, `Security`, `Operations`, `People`, `Product`).
- **Sequential stage progression**: Multi-step approvals run sequentially (Step 1 → Step 2 → Step 3), skipping stages whose condition group evaluates to false.
- **No self-review**: A submitter may never approve, flag, or request changes on their own submission. If a dynamic rule or default assignment resolves to the submitter, ClearCheck automatically reroutes to the step's fallback reviewer (or user's backup reviewer / check owner) and logs an immutable `sod_rerouted` event.
- **Risk scores are additive heuristics**: Clamped to `0–100` (`<22` low, `22–44` medium, `45–69` high, `≥70` critical) to prioritize the queue and drive escalation rules.
- **Sample assets**: Pre-seeded screenshots, invoices, and documents are generated as clean SVGs so evaluators see realistic visual evidence immediately without needing external image dependencies.

---

## 4. What I Would Build Next
1. **Real OCR & LLM-Assisted Evidence Extraction**: Parse uploaded PDFs/images to auto-populate `amount`, `vendorName`, `date`, and detect signature presence — while keeping deterministic rules as the enforceable guardrail.
2. **Parallel Approval Groups & Quorum Rules**: Support "2 of 3 Finance reviewers" or parallel Legal + Security sign-offs at the same stage.
3. **Slack / Email Nudges & Automated Escalations**: Scheduled reminders for overdue checks, approaching SLA breaches, and open follow-ups, plus one-click policy acknowledgements from Slack.
4. **Immutable Exportable Audit Packs**: Generate a single ZIP/PDF dossier per quarter containing all approved submissions, SHA-256 manifests, resolved routing rules, and review timelines.
5. **SSO, RBAC Hardening & Multi-Tenancy**: Replace the demo persona switcher with OIDC auth, tenant-scoped PostgreSQL tables, and strict server-side authorization checks verifying the acting user belongs to `activeStep.approverIds`.
