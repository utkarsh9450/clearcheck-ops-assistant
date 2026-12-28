# AI Workflow Notes

## Tools used
- **Antigravity** (agentic coding assistant) — used for breaking down the brief, scaffolding the project, writing the backend/frontend and unit tests, and running build and API checks.

## How I used it
1. **Started from the user problems and domain model.** Before generating UI, I worked through the data model (`OperationalCheck`, `WorkflowStep`, `ConditionGroup`, `Submission`, `PreScreenResult`, `FollowUp`) and mapped each of the three user problems in the brief to a specific screen and backend module.
2. **Built the core logic separately from the app shell.** `routingEngine.ts` (conditional stages, dynamic approvers, separation-of-duties fallback) and `preScreenEngine.ts` (completeness, SHA-256 duplicates, audit log pattern scanning, prior-cycle diffs) were written as plain TypeScript functions with no Express or React imports, then wired into the API and UI.
3. **Seeded realistic demo data early.** Rather than testing against empty states, the seed script generates 5 dual-role users, 5 multi-step checks, 11 submissions across every status, 4 follow-ups, and SVG/log evidence files so every workflow is immediately usable.
4. **Added targeted tests and checks.** Generated `node:test` unit tests for the routing and pre-screening engines, plus strict TypeScript checks for both client and server (`npm run typecheck`), a production build, and a live HTTP smoke test.

## Where I changed or steered the output
- **Avoided native SQLite dependencies.** Instead of pulling in `better-sqlite3` (which often trips over native compilation across Node versions), I verified Node `v25.2.1` ships `node:sqlite` (`DatabaseSync`) and built the DB layer on top of that.
- **Enforced separation of duties on both sides.** Relying only on UI filtering isn't enough for a self-review rule, so I made sure the routing engine auto-reroutes self-reviews to a fallback reviewer *and* `POST /api/submissions/:id/review` independently rejects `actorId === submitterId` with `403`.
- **Reused the backend engine for the simulator.** Rather than duplicating rule evaluation in React for the Check Builder's Live Routing Simulator, I wired it to `POST /api/checks/simulate-routing` so previews can never drift from real routing behavior.
- **Fixed a broken toast wrapper during review.** Reviewing `src/App.tsx` turned up a redundant wrapper `<div>` with a stray `${}` inside its `className` string. I removed the extra wrapper and kept a single clean toast element.
- **Verified behavior at the API level, not just build.** Running `typecheck`, `test`, and `build` wasn't enough on its own, so I also booted the compiled server (`dist-server/index.js`) and smoke-tested health, seeded counts, `SUB-102`'s automatic SoD reroute, the `403` self-review guard, SPA HTML, and static SVG/log serving. (Interactive browser click-through testing is still something I'd do manually before calling it finished.)
