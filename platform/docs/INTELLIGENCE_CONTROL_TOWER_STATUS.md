# MIRṢAD Intelligence & Control Tower — Delivery Status

Status refreshed against `main` at commit `a8966244bcfc47e79648440b264db8d22fc11c1a` on 2026-12-10. PR #7 is merged. This is an implementation record, not a claim that the new Worker code is live.

## Implemented on the feature branch

- Updated the control-tower registry to 37 operational modules, with live/off states kept explicit rather than presenting dependency-blocked units as active.

### Early warning
- D1-backed topic creation and content-item linking.
- Spike scan compares a recent window with the preceding seven-window baseline.
- Minimum evidence and baseline thresholds; same-day deduplication.
- Warning evidence rows, level and confidence.
- Human confirmation/dismissal requires a review note and writes an audit entry.
- No automatic publication.

### Knowledge graph
- D1-backed entities, source evidence, mentions, and relationships.
- Entity and relationship review queues with accept/reject notes.
- Mention extraction uses literal entity-name/alias matching in the selected content item only.
- Relationship creation requires accepted entities and a source URL or content item.
- Owner-only merge/split operations preserve evidence and audit the mutation.
- No inferred sensitive relationships.

### Investigation desk
- Case creation and membership-based access.
- Every case read attempt is recorded in the access log.
- Global platform roles do not bypass case membership.
- Protected-source evidence is visible only to a member whose case-level role is `owner`; it is hidden from case viewers and collaborators.
- Evidence, questions, answers, timeline, member management, and access-log reads are API-backed and audited.

### Media forensics
- Browser upload is read in Worker memory (maximum 10 MB) to calculate SHA-256, byte size, and coarse media type.
- The uploaded bytes are not stored; only the fingerprint and metadata are saved.
- A human review note can be recorded.
- Explicit limitations are shown: SHA-256 equality is not proof of authenticity; EXIF analysis, perceptual similarity, reverse-image search, and persistent original-file storage are not enabled in this Worker implementation.
- No automated “fake/original” verdict.

### Coverage gaps and follow-ups
- Coverage scan uses linked external-source materials and the platform's approved/published items.
- Gaps have a status and deduplication key.
- A reviewed gap can be converted into an explicitly written follow-up task.
- Follow-ups require a real external event when created directly; no tasks are generated merely from a number in text.
- Assignment, due date, sent/answered/closed transitions, response text, and audit entries are supported.

### Global search
- Server-side D1 query with page/limit, date range, source, author, status, content kind, platform, and sort parameters.
- Searches content, news, intake/radar items, claims, tasks, assets, graph entities, warnings, coverage gaps, follow-ups, and only those investigation cases the current user is a member of.
- UI includes filters, pagination, mobile-visible controls, and Ctrl+K.
- Some filters are domain-specific: platform applies to intake/radar rows; author and content kind apply to content rows. Search does not expose protected case evidence.

### Editorial suggestions
- Added local-rule suggestions for titles, hashtags, keywords, and summary.
- Added optional Workers AI / configured provider modes for rewrite, shorten, SEO, entity extraction, reel outline, and infographic outline.
- Added database-backed similar-content and previous-coverage candidates.
- Suggestions are not silently written into the original text. Rewrite/shorten require an explicit accept action; other suggestions are inserted only after the user selects them.
- Provider-dependent modes report unavailable when no AI binding/key is configured.

## Explicitly not complete / not enabled

### Passkeys / biometric sign-in
- Implemented on the feature branch using native WebAuthn in the Cloudflare Worker; no Better Auth assumption and no biometric templates are collected or stored.
- Owner/staff login page offers discoverable passkey login with user verification; registration requires a resident credential and user verification.
- Registration accepts `none` attestation and currently supports ES256 and RS256 credential public keys.
- Challenge checks bind the ceremony to the exact origin and RP ID, require user presence and user verification, expire after five minutes, and are single-use.
- Assertion signatures are verified with the stored public key; authenticator counters are checked when the authenticator supplies non-zero counters.
- Users can register multiple devices, name/revoke individual credentials, and revoke other active sessions. Existing owner login links remain as a recovery path.
- Integration tests generate a test credential, exercise registration and signed login, reject replay, verify session revocation, and reject a revoked credential.

### Forensics beyond fingerprinting
- EXIF, perceptual similarity, video frame analysis, and reverse-image search remain unavailable in the Worker. The existing Node/SQLite forensic library is not imported into the Worker because it depends on Node filesystem/process APIs.

### Release
- PR #7 was merged into `main` (merge commit `2d559f4c77e65152574346c1f4409409b45962fc`).
- The GitHub Pages build/deployment on the refreshed `main` commit completed successfully. This does not deploy the Cloudflare Worker.
- The production Worker workflow was still listening for pushes to `platform-dev`, so the merge to `main` did not trigger a Worker deployment.
- A separate draft PR #8 now changes production Worker deployment to a manual, explicitly confirmed action from `main`; it has not been merged or run.
- No production D1 migration and no live publishing were performed.
- Runtime D1 tables are created lazily by the Worker on first use; production availability is not claimed until a separately approved deployment and smoke test.

## Verification

- Added Worker integration tests with a D1-compatible SQLite test adapter, including a synthetic WebAuthn registration/assertion ceremony.
- Coverage includes authorization, warning thresholds/deduplication/review, no auto-publication, graph provenance/review/merge/split, case membership and protected evidence, forensic fingerprint limitations, gap conversion, follow-up deduplication/assignment/state transitions, and search access boundaries.
- Latest verified CI on `main` commit `a896624`: 172 tests passed, 0 failed in `Platform checks`; the `Check` workflow also completed successfully.
- The D1 backup workflow completed successfully on the same commit.
- These checks validate repository tests and backup export/restore checks; they do not prove that the production Worker or its new D1 endpoints are live.
