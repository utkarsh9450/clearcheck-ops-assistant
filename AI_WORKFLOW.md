# AI-Assisted Development Workflow Notes

> *Note: Update any personal reflections below to match your final walkthrough before submitting.*

## Tools Used
- **Antigravity (agentic coding assistant)** — used end-to-end for problem decomposition, architecture scaffolding, backend/frontend implementation, automated test authoring, and verification.

## How I Used AI in the Workflow
1. **Problem Decomposition & Domain Modeling**: Parsed the assignment brief into concrete domain entities (`OperationalCheck`, `WorkflowStep`, `ConditionGroup`, `Submission`, `PreScreenResult`, `FollowUp`) and mapped each of the three user problems directly to dedicated architectural modules and UI surfaces.
2. **Separated Core Engines First**: Built `routingEngine.ts` (multi-step conditional evaluation, dynamic approver overrides, Separation of Duties fallback rerouting) and `preScreenEngine.ts` (completeness checks, SHA-256 duplicate detection, audit log anomaly scanning, prior-cycle comparisons) as pure, framework-free TypeScript modules before wiring Express routes or React components.
3. **Full-Stack Implementation & Seed Realism**: Generated realistic cross-department users, multi-step operational checks, and embedded SVG receipts/screenshots/documents plus real audit logs so every workflow can be exercised immediately.
4. **Automated Verification**: Added `node:test` unit tests covering conditional stage skipping, high-risk escalation, dynamic department overrides, Separation of Duties rerouting, clean auto-approval suggestions, and duplicate/log-anomaly flagging, plus TypeScript type-checking and production build verification.

## Key Checks, Corrections & Refinements Made During Build
- **Database dependency choice**: Verified Node `v25.2.1` supports built-in `node:sqlite` (`DatabaseSync`) rather than adding `better-sqlite3`, eliminating native addon build failures across environments.
- **Separation of Duties enforcement**: Added enforcement in **both** the routing engine (auto-rerouting step approvers away from the submitter with an audit event) and the API mutation handler (`POST /api/submissions/:id/review` returns `403` if `actorId === submitterId`), so the rule holds even via direct API calls.
- **Same-engine Live Rule Simulator**: Wired the Check Builder's simulator directly to `POST /api/checks/simulate-routing`, reusing `resolveWorkflowSteps` instead of duplicating rule logic in the frontend — preventing drift between simulated previews and actual runtime routing.
- **Toast markup cleanup**: Caught and removed a redundant wrapper `<div>` with an uninterpolated class string in `src/App.tsx` during code review before final verification.
- **Runtime & Build Verification**: Verified with `npm run typecheck`, `npm run test`, `npm run build`, and live smoke tests against the running server/API.
