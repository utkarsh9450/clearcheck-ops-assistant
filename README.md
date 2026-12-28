# ClearCheck — Evidence Collection & Risk Review Assistant

A lightweight internal operations prototype built for the **Sprinto Forward Deployed Engineer Take-Home Assignment**.

ClearCheck lets organizations define recurring operational checks, collect evidence (screenshots, audit logs, receipts, acknowledgements), run automated pre-screening to accelerate reviews, execute conditional multi-step approval workflows, and track risky items & follow-ups.

---

## How ClearCheck Solves the Three Core User Problems

### 1. Reviewer: *"It takes me a lot of time to complete my review."*
- **Automated Pre-Screen Assistant** (`server/src/engine/preScreenEngine.ts`): Every submission is automatically scanned for completeness, required fields, SLA freshness, duplicate file checksums (SHA-256), high-value/vendor/PII thresholds, and suspicious audit log patterns (`MFA_BYPASS`, `ACCESS_DENIED`, `admin role granted`, `CRITICAL`).
- **Prior-Cycle Comparison**: Diffs file count and spend against the last approved baseline for that check (e.g., `+38% vs Q3 2026`).
- **Inline Evidence Viewer with Highlighted Log Lines**: Inspect SVG/image screenshots, receipts, and audit logs without downloading anything; risky log lines are highlighted in amber/rose.
- **Fast Triage Split-Pane Queue + Keyboard Shortcuts**: Navigate and resolve reviews with `J`/`K` (next/prev), `A` (approve), `F` (flag & auto-create follow-up), and `R` (request changes), plus **canned feedback chips** and **1-click Batch Approve** for low-risk, 100%-complete items.

### 2. Check Owner: *"I want to make my reviews multi-step, with different approvers depending on context."*
- **Visual Multi-Step Workflow Builder** (`Checks & Workflows` tab): Add, remove, and reorder approval stages per check.
- **Conditional Stage Activation**: Attach `ALL` / `ANY` rule groups based on submission context (`amount > 1000`, `vendorTier == critical`, `riskLevel in [high, critical]`, `containsPii == true`, `isOverdue == true`, etc.). Skipped stages are explicitly recorded with the reason they were bypassed.
- **Dynamic Approver Overrides**: Route the same stage to different approvers depending on context (e.g., Engineering expenses → Priya, Finance access logs → Arjun).
- **Live Routing Simulator**: Adjust submitter, department, amount, vendor tier, risk level, PII, warnings, and overdue flags directly beside the builder and see active vs skipped stages, dynamic overrides, and Separation of Duties rerouting update live.

### 3. User with Two Roles: *"I am a submitter for some checks and a reviewer for other checks."*
- **Per-Check Scoped Roles (Not Global Silos)**: Users do not have a rigid global "Admin" vs "Employee" role. Switch between any of the 5 seeded personas in the top header (`Priya Nair`, `Arjun Mehta`, `Maya Lin`, `Elena Ortiz`, `Sam Rivera`).
- **Unified Action Inbox (`My Inbox`)**: Combines everything owed by the current user with crisp, color-coded role pills: `REVIEW` (plum), `SUBMIT` (teal), and `FOLLOW-UP` (amber).
- **Automatic Separation of Duties (SoD)**: Enforced both in the routing engine and server-side on `POST /api/submissions/:id/review`. For example, **SUB-102** is Priya's own Engineering AWS Access Audit — Step 1 automatically reroutes from Priya to Elena Ortiz, displaying an explicit audit badge.

---

## Quick Start (Run Locally)

**Prerequisites:** Node.js `v22+` (uses built-in `node:sqlite` on Node 22.5+ / Node 25 — tested on `v25.2.1`, zero native compilation required).

```bash
# 1. Install dependencies
npm install

# 2. Run the app (API on :3001 + Vite dev server on :5173)
npm run dev
```

Open **http://localhost:5173** in your browser.

### Useful Commands
| Command | Purpose |
| --- | --- |
| `npm run dev` | Starts Express API (`:3001`) + Vite frontend (`:5173`) concurrently |
| `npm run test` | Runs unit tests for the routing engine, SoD guard, and pre-screen engine |
| `npm run typecheck` | Type-checks both frontend (`tsconfig.json`) and backend (`tsconfig.server.json`) |
| `npm run build` | Builds production web bundle (`dist/`) and compiled API (`dist-server/`) |
| `npm run start` | Runs production server serving both API and built UI on `:3001` |
| `npm run db:reset` | Deletes and re-seeds `data/clearcheck.sqlite` and sample assets |

*(You can also click **Reset Demo** in the top header bar anytime.)*

---

## Project Architecture

```text
clearcheck-ops-assistant/
├── server/src/
│   ├── index.ts                       # Express 5 REST API + static uploads & SPA fallback
│   ├── types.ts                       # Backend domain model types
│   ├── db/
│   │   ├── database.ts                # node:sqlite schema, CRUD queries & realistic seed data
│   │   ├── sampleAssets.ts            # Generates SVG receipts/screenshots/docs & sample logs
│   │   └── reset.ts                   # CLI reset script
│   └── engine/
│       ├── routingEngine.ts           # Pure multi-step conditional routing + SoD engine
│       ├── preScreenEngine.ts         # Pure evidence completeness, anomaly & diff analyzer
│       └── __tests__/engines.test.ts  # Automated Node test suite
├── src/
│   ├── App.tsx                        # Unified header, persona switcher, metrics ribbon, router
│   ├── types.ts                       # Client domain types
│   ├── api/client.ts                  # Typed fetch wrapper for REST API
│   └── components/
│       ├── Badge.tsx                  # Avatars, RolePill, RiskBadge, StatusBadges
│       ├── UnifiedInboxView.tsx       # Dual-role inbox (SUBMIT / REVIEW / FOLLOW-UP)
│       ├── ReviewQueueView.tsx        # Fast split-pane triage, shortcuts, batch approve
│       ├── EvidencePreview.tsx        # Image/receipt preview + highlighted audit log viewer
│       ├── WorkflowStepper.tsx        # Active/skipped/SoD multi-step approval visualizer
│       ├── ChecksBuilderView.tsx      # Check & rule builder + live routing simulator
│       ├── FollowUpsView.tsx          # Unresolved/risky items tracker with notes thread
│       └── SubmitEvidenceModal.tsx    # Real file uploads + quick clean/risky sample log triggers
├── WRITEUP.md                         # Key decisions, trade-offs, assumptions & roadmap
└── AI_WORKFLOW.md                     # Notes on agentic AI workflow & human review notes
```
