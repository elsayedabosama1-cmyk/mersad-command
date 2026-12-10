# MIRṢAD Intelligence & Control Tower — Execution Plan

## Goal
Complete the existing intelligence center in `mersad-command`. Extend the current platform; do not create a parallel app, duplicate data stores, or replace the current MIRṢAD identity.

## Verified baseline from the current `main` branch
- The UI already exposes an intelligence center (`intel()` in `platform/worker/src/ui.js`), a monitoring hub (`watchHub()`), tracking, forecasting, and global search.
- `GET /api/intel` aggregates real D1 data for sources, radar stories, claims, editorial items, comments, rights, and module status.
- Source management endpoints exist: add, activate/deactivate, and delete. They are owner-only and write audit entries/source overrides.
- `GET /api/radar`, `GET /api/track`, and `GET /api/forecast` expose existing monitoring and forecast data.
- `GET /api/search` searches content, imported news, threads, claims, tasks, and assets. It currently returns a capped set per group and does not yet expose the full filter/pagination contract requested.
- Early-warning schema exists in `platform/db/migrations/011_warnings.sql`; media-forensics schema exists in `013_forensics.sql`.
- The implementation-status document explicitly marks several intelligence modules as partial. Treat that document as a baseline to verify, not as proof that every listed feature is live.
- `.github/workflows/deploy-platform.yml` currently deploys on pushes to `platform-dev`. Do not change deployment behavior without verifying the intended production branch and owner approval.

## Delivery rules
1. Keep all work on this feature branch until reviewed.
2. No production deployment, live publishing, destructive data migration, secret changes, or real external notifications as part of development.
3. Every dashboard metric must show its source and last-updated time; missing data must say unavailable, never be fabricated.
4. AI outputs are suggestions, carry source references where possible, and require human review before being treated as verified facts or published.
5. Enforce permissions in the Worker/API, not only by hiding UI buttons.
6. Every consequential mutation must write an audit record with actor, action, entity, entity ID, timestamp, and outcome.
7. Keep sensitive case evidence access restricted by explicit case-level permissions, including restrictions that can apply to senior roles.
8. Never label media as fake solely from automated heuristics; show method, confidence, and limitations for human review.

## Work packages

### A. Intelligence home / Control Tower
- Replace the current long, disclosure-based intelligence page with a responsive command dashboard while preserving existing routes and data contracts.
- Header: global search, current data timestamp, system/source health, alerts.
- Main panels: active warnings, radar/story stream, coverage gaps, open investigations, follow-up tasks, source health, trend signals, and latest reports.
- Each panel links to its real module detail screen; empty and unavailable states are explicit.
- Provide mobile-first layout and keyboard-accessible controls.

### B. Early Warning review workflow
- Add API-backed list/detail/review actions for pending, confirmed, and dismissed warnings.
- Show level, score, confidence, topic, evidence, source links, created time, and review history.
- Human reviewer can confirm/dismiss with a required note; preserve original evidence.
- Link warning to a radar/content item where a verified relationship exists.
- Add tests for deduplication, permissions, review audit, and evidence retention.

### C. Knowledge graph
- Add a human-review screen for entities, mentions, and relationships.
- Display provenance for every extracted entity/edge.
- Support accept, reject, merge, and split only with explicit permission and audit.
- Do not automatically infer sensitive relationships or publish unreviewed graph claims.

### D. Media forensics
- Build a review queue and result detail view on existing forensic tables.
- Display hash, byte size, media type, methods, results, confidence, limitations, and original asset reference.
- Separate technical signals from editorial conclusions; no automated “fake” verdict.
- Reverse-image search remains disabled/unavailable until a provider is explicitly configured.

### E. Investigation desk
- Add case list/detail, members, evidence, questions, timeline, and access log screens using existing case APIs/tables.
- Apply case-level permissions to every read and write endpoint.
- Protected evidence must be inaccessible to unauthorized roles, including privileged roles when a case restriction requires it.
- Record evidence access and all case mutations in the audit trail.

### F. Coverage gaps and follow-ups
- Add a coverage-gap queue with evidence, importance, related story, and status.
- Convert a reviewed gap into a follow-up task without duplicate task creation.
- Add follow-up assignment, due date, response, close/reopen, and audit history.
- Keep generated follow-up questions editable and source-grounded.

### G. Global search
- Preserve the current search endpoint and expand it compatibly.
- Add server-side pagination, filters (date, source, section, author, status, platform, content type), and sorting.
- Index/cover intelligence cases, entities, warnings, evidence metadata, follow-ups, archive, and media.
- Add keyboard shortcut Ctrl+K and a clear mobile search control.
- Never implement global search by filtering only the currently loaded browser list.

### H. Shared item actions and editorial AI tools
- Standardize item actions where appropriate: open/preview, edit, copy, approve/reject, publish/schedule, pause/resume, archive/restore, and audit history.
- Show only actions the current role may perform, but always enforce the same rule in the API.
- Destructive operations require confirmation; prefer reversible archive/soft-delete where data model permits.
- Add AI suggestion actions for headline options, hashtags, keywords, summary, SEO description, entity/place extraction, duplicate detection, previous-coverage links, and reel/infographic adaptation.
- Suggestions must be editable and accept/reject individually; never overwrite source text automatically.

### I. Passwordless biometric sign-in
- First inspect the actual authentication stack and current Better Auth configuration.
- Implement WebAuthn/passkeys with Android Credential Manager and browser WebAuthn only if compatible with the current stack.
- Store credential public keys and metadata only; never collect or store biometric templates.
- Support multiple registered passkeys/devices, rename/revoke, session revocation, and audit events.
- Do not remove existing recovery/login paths until migration and recovery tests pass.

### J. Quality, observability, and release
- Add API authorization tests, data-integrity tests, UI script parse checks, accessibility checks, and mobile viewport checks.
- Verify each dashboard panel against real D1-backed API responses.
- Mark provider-dependent integrations as disabled until credentials and permissions are configured.
- Update implementation-status and architecture docs only after tests demonstrate the new status.
- Production deployment remains a separate owner-approved step.

## Acceptance criteria
- No dashboard card displays fabricated counts or stale data as current.
- Every panel opens a working detail view or clearly states why it is unavailable.
- Unauthorized API requests fail even if called directly.
- Warning, entity, case, evidence, gap, and follow-up mutations are audited.
- Protected evidence access is tested for every role class.
- Search filters and pagination execute server-side and are covered by tests.
- AI suggestions never auto-publish or silently replace original content.
- Multiple passkeys can be registered and revoked without locking the account out.
- CI passes on this branch; no production deployment is triggered by this work branch.

## Immediate implementation order
1. Inspect and map the existing API handlers, DB migrations, and tests for warnings, graph, forensics, cases, gaps, and follow-ups.
2. Add missing/unsafe API authorization and audit tests before UI work.
3. Complete the intelligence dashboard and the early-warning review screen.
4. Complete investigation and media-forensics review screens.
5. Complete coverage gaps/follow-ups and knowledge graph review.
6. Expand global search and shared actions.
7. Implement passkeys after auth-stack verification.
8. Run full CI and request review before merge or deployment.

## Deployment boundary discovered during review
The advanced-module route handlers currently live in `platform/api/server.js` and use the Node/SQLite service modules. The production-facing Cloudflare Worker is a separate implementation in `platform/worker/src/index.js`; its current route set does not expose the full warnings/entities/forensics/gaps/follow-ups/cases/tower API set. The Worker does expose its own `/api/intel`, `/api/radar`, `/api/track`, `/api/forecast`, and `/api/search` routes.

Therefore, passing the Node API unit tests does not prove that these advanced modules are available in the deployed Worker UI. The first engineering gate is to define and test a D1-compatible Worker service layer or explicitly deploy a compatible API service, then connect the UI to that real service. Do not import `node:sqlite` modules directly into the Cloudflare Worker.

The existing authentication implementation inspected in `platform/lib/auth.js` is password-based scrypt for the Node API. It is not Better Auth or WebAuthn. Passkey work must be designed for the actual deployed Worker auth/session model rather than assuming Better Auth is already configured.
