MIRSAD PLATFORM
ADVANCED MODULES — TECHNICAL IMPLEMENTATION ADDENDUM
Version 1.0 — Approved Scope

INSTRUCTION
Integrate all 15 approved modules into the existing MIRSAD PLATFORM repository.

This is an approved extension of the existing project, not a new application.

The implementation must reuse existing architecture, database entities, APIs, authentication, authorization, design system, workflows, audit logs, notifications, and background jobs.

Do not create duplicate modules or duplicate business logic.

Do not stop after creating UI mockups or documentation. Implement working features, test them, and commit the changes to the existing GitHub repository.

============================================================
PART 1 — MANDATORY REPOSITORY AUDIT
============================================================

Before implementation:

1. Inspect the entire repository, branches, commits, workflows, existing database schemas, APIs, UI routes, and services.
2. Identify existing functionality that overlaps with these 15 modules.
3. Prepare an internal capability map showing:
   - Existing components to reuse.
   - Existing components to extend.
   - New components genuinely required.
   - Duplicate functionality that must not be created.
4. Preserve existing data and backward compatibility.
5. Use database migrations for schema changes.
6. Follow existing repository-specific automated writer and deployment safeguards.
7. Do not overwrite uncommitted changes.
8. Never expose secrets, credentials, or private datasets.
9. Do not claim integrations are connected unless verified.
10. Implement in small, testable increments.

Create or update:
- docs/ADVANCED_MODULES_ARCHITECTURE.md
- docs/ADVANCED_MODULES_IMPLEMENTATION_STATUS.md
- docs/ADVANCED_MODULES_API.md
- docs/ADVANCED_MODULES_TEST_PLAN.md

============================================================
PART 2 — THE 15 APPROVED MODULES
============================================================

MODULE 01 — MIRSAD EARLY WARNING

Purpose:
An evidence-based early-warning system that detects emerging developments before they become major news events.

Required functionality:
- Monitor incoming news, RSS feeds, approved public sources, and connected social data.
- Detect abnormal increases in coverage volume.
- Detect repeated reports concerning the same location, entity, or issue.
- Identify sudden changes in source activity.
- Detect developing stories and unusual event patterns.
- Correlate multiple independent indicators.
- Generate risk levels: LOW, MEDIUM, HIGH, CRITICAL.
- Display confidence scores and supporting evidence.
- Identify false positives and allow human review.
- Create alerts and link them to Story Profiles.
- Track warning accuracy over time.

Each warning must contain:
- Warning ID.
- Related story or topic.
- Detection time.
- Geographic scope, if known.
- Risk level.
- Confidence score.
- Supporting indicators.
- Source references.
- Explanation.
- Review status.
- Resolution history.

Never present probabilistic forecasts as confirmed facts.

------------------------------------------------------------

MODULE 02 — MIRSAD KNOWLEDGE GRAPH

Purpose:
Create a structured relationship network connecting entities, people, organizations, locations, sources, stories, and events.

Required functionality:
- Entity extraction.
- Entity disambiguation.
- Person profiles.
- Organization profiles.
- Location profiles.
- Event relationships.
- Story relationships.
- Source relationships.
- Timeline visualization.
- Relationship search.
- Duplicate entity detection.
- Manual relationship correction.
- Provenance tracking.

Relationship examples:
- PERSON → WORKS_FOR → ORGANIZATION
- ORGANIZATION → LOCATED_IN → LOCATION
- STORY → INVOLVES → PERSON
- STORY → OCCURRED_IN → LOCATION
- SOURCE → REPORTED → STORY
- EVENT → RELATED_TO → EVENT

Every relationship must preserve its source and evidence.

Do not infer sensitive or unsupported relationships.

------------------------------------------------------------

MODULE 03 — MIRSAD MEDIA FORENSICS

Purpose:
Provide a media verification workspace for images and videos.

Required functionality:
- Image and video metadata extraction.
- File hashing and duplicate detection.
- Perceptual image similarity.
- Video frame extraction.
- Keyframe comparison.
- Reverse-image-search integration where available.
- Detection of previously published versions.
- Comparison of media against source references.
- EXIF inspection.
- File integrity checks.
- Media provenance and source history.
- Suspicious modification indicators.
- Human verification notes.

Important safeguards:
- Do not classify AI-generated or manipulated content with certainty based on unreliable detectors.
- Do not treat missing EXIF data as proof of manipulation.
- Do not claim reverse-image search is available unless a real provider is connected.
- Keep the original file immutable.
- Store analysis results separately from original media.
- Preserve chain-of-custody metadata.

Required output:
A media verification report with:
- Original file reference.
- Hash.
- Metadata.
- Analysis methods.
- Findings.
- Confidence.
- Limitations.
- Reviewer decision.
- Evidence references.

------------------------------------------------------------

MODULE 04 — INVESTIGATION DESK

Purpose:
Provide a dedicated workspace for investigative journalism and long-running editorial investigations.

Required functionality:
- Create investigation cases.
- Assign case owners and collaborators.
- Store documents, links, photos, videos, and evidence.
- Build event timelines.
- Maintain persons and organizations of interest.
- Track allegations and claims separately from verified facts.
- Create research questions.
- Track unanswered questions.
- Record interviews and interview notes.
- Link investigations to Story Profiles.
- Create evidence relationships.
- Manage investigation status.
- Maintain internal comments and review history.
- Export investigation reports.

Security:
- Strict role-based access.
- Restricted case visibility.
- Sensitive-source protection.
- Access logging.
- Secure file storage.
- Retention and deletion policies.

Never expose confidential sources through public APIs or ordinary search results.

------------------------------------------------------------

MODULE 05 — NEWS GAP DETECTOR

Purpose:
Identify important stories and developments that have not received sufficient coverage across MIRSAD destinations.

Required functionality:
- Compare monitored stories against published content.
- Identify stories covered by monitored sources but missing from MIRSAD.
- Identify topics with insufficient follow-up.
- Detect under-covered geographic areas.
- Detect missing perspectives.
- Compare coverage across MIRSAD brands.
- Suggest editorial opportunities.
- Rank opportunities by relevance, importance, and freshness.
- Link each suggestion to supporting stories and sources.

Required output:
- Coverage gap.
- Related story.
- Missing destination.
- Suggested angle.
- Supporting sources.
- Priority.
- Recommendation status.

Do not treat competitor coverage as proof that a story is true.

------------------------------------------------------------

MODULE 06 — FOLLOW-UP GENERATOR

Purpose:
Turn published and developing stories into structured follow-up opportunities.

Required functionality:
- Generate follow-up questions.
- Identify missing information.
- Track unanswered questions.
- Monitor new developments.
- Suggest requests for comment.
- Identify relevant authorities or organizations.
- Create follow-up assignments.
- Link follow-ups to original stories.
- Track response deadlines.
- Record responses and evidence.
- Suggest update notifications for previously published content.

Workflow:
Published Story → Follow-up Suggestions → Editorial Review → Assignment → Research → Verification → Update Approval → Publication.

The system must not automatically publish allegations or unverified follow-up claims.

------------------------------------------------------------

MODULE 07 — MIRSAD AD MANAGER

Purpose:
Manage advertising operations across MIRSAD brands and destinations.

Required functionality:
- Advertiser profiles.
- Client contacts.
- Campaign creation.
- Campaign objectives.
- Advertising packages.
- Ad placements.
- Booking calendar.
- Campaign schedules.
- Deliverables.
- Creative assets.
- Approval workflow.
- Campaign status.
- Performance reports.
- Invoices and payment status.
- Contract and document attachments.
- Campaign history.

Campaign statuses:
DRAFT, PROPOSAL, APPROVED, SCHEDULED, ACTIVE, PAUSED, COMPLETED, CANCELLED.

Requirements:
- Support multiple brands and destinations.
- Separate editorial content from paid advertising.
- Identify sponsored content clearly.
- Track campaign obligations.
- Do not claim advertising revenue has been collected unless a payment record confirms it.

------------------------------------------------------------

MODULE 08 — MIRSAD BUSINESS INTELLIGENCE

Purpose:
Provide financial and operational performance analysis for MIRSAD brands.

Required functionality:
- Revenue tracking.
- Expense tracking.
- Production costs.
- Campaign profitability.
- Client receivables.
- Payment records.
- Brand-level financial reports.
- Monthly and annual comparisons.
- Budget planning.
- Revenue forecasting.
- Cost-center management.
- Financial export.

Key indicators:
- Total revenue.
- Operating expenses.
- Production expenses.
- Gross margin.
- Net operating result.
- Outstanding receivables.
- Campaign profitability.
- Revenue by brand.

Safeguards:
- Separate actual figures from estimates.
- Record data source and calculation method.
- Restrict financial access by role.
- Preserve accounting history.
- Never fabricate revenue or payment information.

------------------------------------------------------------

MODULE 09 — CONTENT LICENSING MARKETPLACE

Purpose:
Manage licensing and permitted reuse of MIRSAD media and editorial content.

Required functionality:
- Content ownership records.
- Rights-holder information.
- Licensing packages.
- Permitted destinations.
- Permitted usage types.
- Geographic restrictions.
- Start and expiration dates.
- License agreements.
- Usage history.
- Renewal reminders.
- License status.
- Client requests.
- Approval workflow.
- Licensing revenue records.

Required safeguards:
- Do not assume MIRSAD owns uploaded content.
- Require ownership or authorization evidence.
- Prevent use after license expiration where applicable.
- Record restrictions and attribution requirements.
- Maintain a complete licensing audit trail.

------------------------------------------------------------

MODULE 10 — DISTRIBUTION ENGINE

Purpose:
Manage content distribution across connected publishing destinations.

Required functionality:
- Destination-specific content formatting.
- Platform-specific metadata.
- Media transformation.
- Publishing queue.
- Scheduling.
- Destination selection.
- Retry management.
- Duplicate prevention.
- Idempotency keys.
- Publishing status.
- Error logs.
- Distribution reports.
- Link published items to original content.
- Track destination-specific versions.

Critical publishing rules:
- Preserve the existing MIRSAD approval policies.
- Never bypass manual approval.
- A scheduled item must still satisfy its approval requirements.
- A major content change invalidates previous approval.
- Do not publish when media processing fails.
- Prevent duplicate publication.
- Respect platform API limitations and rate limits.
- Log the destination, timestamp, result, and external post ID.

Platform integration:
Use official APIs and authorized OAuth connections only.

A configured destination is not automatically a connected destination.

------------------------------------------------------------

MODULE 11 — SMART THUMBNAIL LAB

Purpose:
Create and manage video thumbnail variations and evaluate their performance.

Required functionality:
- Generate thumbnail concepts.
- Create multiple design variations.
- Use destination-specific dimensions.
- Preserve brand identity.
- Add editable text and visual elements.
- Maintain thumbnail versions.
- Preview thumbnails.
- Link thumbnails to videos.
- Record publishing and testing history.
- Compare performance where platform metrics are available.

Testing:
Support controlled experiments when platform policies and available APIs permit them.

Track:
- Impressions.
- Click-through rate.
- Views.
- Watch time where available.
- Testing period.
- Audience and destination context.

Never claim that a thumbnail is the best-performing option without sufficient measured evidence.

------------------------------------------------------------

MODULE 12 — CONTENT ACCESSIBILITY

Purpose:
Make MIRSAD content accessible and improve usability across devices and audiences.

Required functionality:
- Generate subtitle drafts.
- Support subtitle editing.
- Store SRT and VTT files.
- Generate image alt-text drafts.
- Check heading structure.
- Check text contrast.
- Check readability.
- Detect missing captions.
- Detect missing media descriptions.
- Support keyboard navigation checks.
- Accessibility report per content item.

Workflow:
Generate → Review → Correct → Approve → Publish.

AI-generated descriptions and subtitles must remain editable and subject to review.

------------------------------------------------------------

MODULE 13 — CONTENT SYNDICATION

Purpose:
Distribute authorized MIRSAD content to partner websites and external publishing systems.

Required functionality:
- RSS feeds.
- Custom feed configuration.
- Partner profiles.
- API-based distribution.
- Content selection rules.
- Syndication permissions.
- Attribution rules.
- Canonical URLs.
- Partner-specific formatting.
- Delivery logs.
- Duplicate prevention.
- Usage analytics.
- Revocation and expiration handling.

Security:
- API authentication.
- Rate limiting.
- Partner-level permissions.
- Feed access controls.
- Signed requests where appropriate.
- Audit logs.

Only distribute content that MIRSAD is authorized to syndicate.

------------------------------------------------------------

MODULE 14 — MIRSAD CONTROL TOWER

Purpose:
Build the unified command center for the entire MIRSAD platform.

Main dashboard sections:
1. Breaking News.
2. Early Warnings.
3. Stories Under Verification.
4. Investigation Cases.
5. Pending Approvals.
6. Scheduled Publications.
7. Publishing Failures.
8. Connected Accounts.
9. Source Health.
10. Audience Performance.
11. Advertising Campaigns.
12. Financial Summary.
13. Team Tasks.
14. Critical Alerts.
15. Background Job Status.
16. Database and Storage Health.
17. Backup Status.
18. Integration Health.

Required functionality:
- Real-time or appropriately refreshed status.
- Priority-based alerts.
- Drill-down into the relevant module.
- Filters by brand, destination, date, status, and priority.
- Customizable dashboard widgets.
- Role-based visibility.
- Incident acknowledgment.
- Operational activity history.

Do not display fabricated live status.

Show the last successful synchronization timestamp for external data.

------------------------------------------------------------

MODULE 15 — AUTONOMOUS WORKFLOW AGENT

Purpose:
Create a controlled AI agent that can execute approved multi-step workflows within MIRSAD.

Supported capabilities:
- Monitor assigned topics.
- Research connected sources.
- Create story summaries.
- Draft news articles.
- Generate social posts.
- Prepare video scripts.
- Suggest thumbnails.
- Create follow-up tasks.
- Prepare destination-specific versions.
- Generate editorial reports.
- Organize archive records.
- Notify responsible users.
- Prepare approval requests.

Workflow architecture:
Trigger → Task Planning → Permission Check → Data Retrieval → AI Processing → Validation → Human Review → Authorized Action → Audit Log.

Required controls:
- Explicit permission scopes.
- Human approval for sensitive actions.
- Manual approval before publishing where required.
- No privilege escalation.
- No unrestricted access to connected accounts.
- No access to confidential investigation data without authorization.
- Execution limits and rate limits.
- Token and cost monitoring.
- Cancellation and pause controls.
- Complete action history.
- Retry and failure handling.
- Idempotent execution.

Agent modes:
1. OBSERVE: read and monitor only.
2. ASSIST: prepare drafts and recommendations.
3. EXECUTE APPROVED TASKS: execute explicitly authorized non-publishing operations.
4. PUBLISH: only through existing destination policies and explicit required approvals.

The agent must never override the approval engine or destination policies.

============================================================
PART 3 — SHARED DATA ARCHITECTURE
============================================================

Reuse existing tables wherever possible.

Extend the database only when necessary.

Potential new entities include:
- early_warnings
- warning_indicators
- warning_evidence
- knowledge_entities
- knowledge_relationships
- entity_mentions
- media_forensic_jobs
- media_analysis_results
- investigation_cases
- investigation_evidence
- investigation_questions
- investigation_assignments
- coverage_gaps
- follow_up_tasks
- advertisers
- ad_campaigns
- ad_placements
- ad_deliverables
- financial_transactions
- financial_categories
- content_licenses
- license_usage_records
- distribution_jobs
- distribution_destinations
- thumbnail_variants
- thumbnail_experiments
- accessibility_reports
- accessibility_assets
- syndication_partners
- syndication_deliveries
- control_tower_events
- agent_definitions
- agent_runs
- agent_tasks
- agent_permissions
- agent_action_logs

These are proposed logical entities, not a requirement to create duplicate tables.

Use existing tables and relationships when equivalent functionality already exists.

All records must support appropriate:
- IDs.
- Timestamps.
- Ownership.
- Status.
- Audit metadata.
- Relationships.
- Retention rules.

Use database constraints and indexes where appropriate.

============================================================
PART 4 — CROSS-MODULE INTEGRATION
============================================================

The modules must work together.

Required examples:

1. EARLY WARNING creates or updates a STORY RADAR item and generates a CONTROL TOWER alert.
2. KNOWLEDGE GRAPH links entities extracted from news stories and investigations.
3. MEDIA FORENSICS attaches its reports to stories and investigation evidence.
4. NEWS GAP DETECTOR creates editorial opportunities and FOLLOW-UP tasks.
5. FOLLOW-UP GENERATOR updates the relevant story timeline.
6. AD MANAGER links campaigns to authorized publishing destinations and BUSINESS INTELLIGENCE.
7. CONTENT LICENSING checks rights before DISTRIBUTION ENGINE execution.
8. DISTRIBUTION ENGINE uses existing approval policies and AUTO WATERMARK processing.
9. SMART THUMBNAIL LAB links variants to video content and POST INSIGHTS.
10. CONTENT ACCESSIBILITY checks content before final publication.
11. CONTENT SYNDICATION checks licensing permissions before delivery.
12. CONTROL TOWER aggregates operational events from all modules.
13. AUTONOMOUS WORKFLOW AGENT coordinates permitted workflows without bypassing security or approvals.

Use shared event schemas and background jobs where appropriate.

Avoid tightly coupling unrelated modules.

============================================================
PART 5 — USER INTERFACE REQUIREMENTS
============================================================

All interfaces must:
- Support Arabic RTL.
- Work on desktop, tablet, and mobile.
- Reuse the existing MIRSAD design system.
- Use consistent status indicators.
- Support search and filtering.
- Provide useful empty states.
- Provide loading and error states.
- Include permission-aware actions.
- Support audit history.
- Avoid static placeholder metrics.

Every dashboard card must open the relevant functional page.

============================================================
PART 6 — SECURITY AND PRIVACY
============================================================

Implement:
- Role-based access control.
- Investigation-level permissions.
- Financial data restrictions.
- Licensing and ownership controls.
- Secure media storage.
- Protected API endpoints.
- Input validation.
- Rate limiting.
- Secure secrets management.
- Audit logging.
- Retention and deletion policies.

Do not expose private sources, confidential investigations, payment data, OAuth tokens, or sensitive documents.

Respect applicable privacy laws and third-party platform terms.

============================================================
PART 7 — TESTING AND ACCEPTANCE CRITERIA
============================================================

For every module:
1. Unit tests.
2. API tests.
3. Database tests.
4. Authorization tests.
5. Workflow tests.
6. Failure and retry tests.
7. UI smoke tests where applicable.

Required cross-module tests:
- A warning creates a valid alert and story reference.
- Entity relationships preserve provenance.
- Media reports preserve original file integrity.
- Investigation permissions prevent unauthorized access.
- Coverage gaps do not create duplicate tasks.
- Follow-up tasks link to their original stories.
- Advertising revenue matches recorded financial transactions.
- Expired licenses prevent unauthorized distribution.
- Publishing cannot bypass approval.
- Thumbnail experiments preserve their measured data.
- Accessibility reports identify missing required assets.
- Syndication respects partner permissions.
- Control Tower reflects actual system states.
- Autonomous agents cannot exceed assigned permissions.
- Every consequential operation creates an audit record.

No module is considered complete solely because its page exists.

============================================================
PART 8 — IMPLEMENTATION PRIORITY
============================================================

Implement in this order:

PHASE A — Foundation:
- Repository audit.
- Shared data architecture.
- Permissions.
- Event and audit infrastructure.

PHASE B — Intelligence:
- EARLY WARNING.
- KNOWLEDGE GRAPH.
- MEDIA FORENSICS.
- NEWS GAP DETECTOR.

PHASE C — Editorial Operations:
- INVESTIGATION DESK.
- FOLLOW-UP GENERATOR.

PHASE D — Business:
- AD MANAGER.
- BUSINESS INTELLIGENCE.
- CONTENT LICENSING MARKETPLACE.

PHASE E — Distribution:
- DISTRIBUTION ENGINE.
- SMART THUMBNAIL LAB.
- CONTENT ACCESSIBILITY.
- CONTENT SYNDICATION.

PHASE F — Unified Operations:
- CONTROL TOWER.
- AUTONOMOUS WORKFLOW AGENT.

Complete and test each phase before expanding the next.

Do not block independent work unnecessarily, but preserve dependency order.

============================================================
PART 9 — GITHUB DELIVERY
============================================================

For each implementation phase:

1. Commit working changes with meaningful commit messages.
2. Run tests and builds.
3. Update documentation.
4. Report actual test results.
5. Push changes through the authorized GitHub workflow.
6. Create or update a Pull Request when appropriate.
7. Verify GitHub Actions results.
8. Preserve existing automated jobs and repository safeguards.

Do not claim a push, deployment, integration, or test succeeded unless it was actually verified.

============================================================
FINAL ACCEPTANCE
============================================================

The deliverable is one integrated MIRSAD PLATFORM.

All 15 approved modules must be represented in the architecture and implementation plan.

Each module must have a clearly documented implementation status:
- IMPLEMENTED AND TESTED
- IMPLEMENTED — EXTERNAL CREDENTIALS REQUIRED
- PARTIALLY IMPLEMENTED
- NOT IMPLEMENTED

Distinguish functional implementation from UI-only work.

Provide:
- Repository and branch links.
- Pull Request links.
- Commit references.
- Test results.
- Database migration status.
- Integration status.
- Remaining blockers.
- Deployment status.

START INSTRUCTION:
Start by auditing the existing repository and integrating these approved requirements into the current architecture. Execute the work; do not return only a plan.
