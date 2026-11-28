# VitaePro 2.0 Milestone 0 assessment

28 November 2026, Brisbane. Source baseline: version-2.00 at 028117e335d548d599bc3ff2bf474485bb68bd45, also present on origin/version-2.00. GitHub defaults to main at ec48f01. The live deployment revision and database schema require host-side verification.

## Existing application and disposition

| Area | Observed implementation | V2 disposition |
| --- | --- | --- |
| Candidate UI | Root HTML/CSS/JS with a landing page, cover letter builder, profile, AI Tools, and application dashboard. SortableJS supports reordering, html2pdf handles PDF, and Mammoth/JSZip support browser-side document work. Shared logic and state are concentrated in script.js. | Reuse templates, previews, and export logic after compatibility tests. Break the UI into workflow modules, preserve legacy access, and add accessible tap/keyboard reorder controls. |
| Authentication | Express registration, bcrypt login, bearer sessions, preferences and reset endpoints. SMTP is conditional. The reset URL references reset-password.html, which is absent from this checkout. The UI stores auth state in localStorage. | Reuse account IDs and compatible hashes. Verify reset routing. Add hardened session handling, revocation, rate limits and administrator MFA. |
| Profile and response library | Browser storage holds profile, résumé and current letter state. The API supports personal responses, shared/crowd reads and response CRUD. Templates are checked-in JavaScript. | Preserve IDs and original content. Add opt-in import of browser data, verification state, response versions, dictation, relevance and consent/moderation. Historical shared content requires a provenance and consent check. |
| Tracker | Application CRUD, dashboard, local persistence paths and saved draft/letter data. | Preserve legacy records and status values. Add canonical vacancies, status events, approval packages, document versions, submission evidence and follow-up history. |
| AI and email | OpenAI extracts job-ad details and generates paragraphs. SMTP supports password resets and operational alerts. | Retain provider boundaries, add scoped inputs, evidence IDs, structured outputs, clarification states and dry-run email sinks. Verify runtime credentials separately. |
| Admin | admin-dashboard.html, database-backed stats and JSON counters. The admin stats route has no authentication middleware visible in Express. The requested /dashboard route and any upstream controls require host verification. | Add isolated platform administration, RBAC, audit logs and operational metrics. Verify current permissions before any public staging. |
| Marketing and billing | Separate Next.js/React app under website with product pages, checkout and portal redirects configured via public environment variables, analytics hook and a product-updates route. | Retain separate marketing build. Verify lead capture, analytics and Stripe environments. Implement entitlement and billing state server-side. No agency hierarchy or ClickSurvey implementation was found in tracked active source. Request the external system details before planning migration or crediting an integration. |
| Operations | cPanel/Passenger instructions, a static Netlify configuration, JSON counters, CSV export, SQLite/MySQL migration and maintenance scripts. | Retain useful runbook context. Replace broad publication with an allowlisted build. Validate host worker support and establish separate infrastructure if needed. |

Tracked functions were assessed from the file inventory, routes, persistence initialization and client entry points. The README describes an older client-only topology. Production-only configuration, external integrations, and exported CSV contents were outside the runtime audit. Treat the tracked export files as potentially sensitive until their provenance is checked.

## Data stores and migration

Express declares users, sessions, responses, applications and password_reset_tokens for MySQL and SQLite. Local fallback uses JSON, and stats have a separate JSON counter file. The declared root dependencies omit better-sqlite3, so a standard install can fall back to JSON. Startup runs schema creation and a legacy application cleanup. Use a disposable database even for boot tests.

Use MySQL as the V2 relational baseline and introduce numbered, checksum-tracked migrations. First obtain a host-side schema and consistent dump, inventory engines, constraints, indexes, collations, grants, triggers, routines, events and extra tables, and compare them with checked-in definitions. Determine whether any JSON fallback was used in production. Preserve original identifiers, status text and timestamps. Map old values into an additive V2 schema and preserve unmapped legacy values for review. Treat local profile, résumé, and current draft data as browser-owned until users explicitly import and verify it.

Extend/reconcile the existing schema in staging before production. Backfill in idempotent, resumable batches, verify per-entity counts, owner relationships and content samples, and quarantine unmapped records. Exercise legacy read/write compatibility before any cutover. Prefer additive migrations and a code/flag rollback over destructive down migrations. Keep original data throughout the compatibility window and reconcile any writes from both versions before replay or restore.

## Proposed application architecture

Keep Express and the existing marketing app. Split candidate APIs into profile, response library, vacancies/matching, application packages, submissions, follow-ups, tenants and entitlements. Use a responsive candidate shell and feature flags with a touch-first workflow. Version API contracts and place documents in private object storage under per-owner keys with expiring downloads and malware scanning. Keep résumé-extracted facts pending verification. Store provenance and evidence IDs for user claims. Community examples carry style and structural guidance only. Missing evidence produces a clarification task.

Use a relational transactional outbox and a separately deployable worker with leases, bounded retries, cancellation, dead-letter handling and an operator view. Keep the job source record and each application pathway when consolidating duplicates. Apply mandatory exclusions first, distinguish unknown and failed requirements, then calculate an explainable, versioned score with separately configurable discovery, preparation and submission thresholds.

Separate provider discovery from application delivery. Adapter capabilities cover discovery, preparation, documents, screening, submit, confirmation and status. Enable a capability only after permission, credential scoping and contract testing in a sandbox. Use stable vacancy identities, user/vacancy application uniqueness and operation idempotency. Move ambiguous send outcomes to verification before allowing retries.

Build manual submission first, including the original link, downloadable documents, copyable screening responses, instructions and explicit user confirmation. Assisted mode adds a review queue. Autopilot stays off by default. Check current consent, limits, exclusions, platform scope and verified required answers immediately before any authorised send. Pause takes effect before queued work can send. Treat follow-up sending as separately authorised.

## Integration feasibility

| Source | Evidence and release posture |
| --- | --- |
| SEEK | Approval required. Published products cover hirer posting, export of applications and profile prefilling. Candidate-side discovery and submission rights remain unverified. Provide manual handoff from the outset. [SEEK Developer](https://developer.seek.com/introduction) |
| Indeed | Job Sync is for posting. Indeed Apply delivers applications to an ATS. Send Candidates also uses application terminology but its terms scope it to employer-side ATS synchronisation. Verify a separate agreement covering VitaePro candidate-side use before any automation. [Job Sync](https://docs.indeed.com/job-sync-api/integrate-with-job-sync-api), [Send Candidates terms](https://docs.indeed.com/legal-terms/send-candidates) |
| LinkedIn | Apply Connect is a certified partner ATS workflow. A candidate-side use case for VitaePro remains unverified. Start with manual handoff. [Apply Connect](https://learn.microsoft.com/en-us/linkedin/talent/apply-connect?view=li-lts-unversioned) |
| Jora | No candidate-side API is confirmed for this use case. Ask Jora for authorised feed and delivery options before building an adapter. [Jora Australian terms](https://au.jora.com/cms/terms-of-service) |
| CareerOne | Public terms prohibit automated data gathering or extraction. Use manual handoff and obtain written approval for any broader access. [CareerOne terms](https://www.careerone.com.au/terms) |
| Employers and recruitment platforms | Start with a user-entered job link and permitted ad text, plus explicitly licensed feeds. Assess any employer/ATS sandbox and documented permission case by case. Form automation across arbitrary portals and dependable confirmation after ambiguous results cannot be assumed. |

No platform integration was exercised or established by this audit. Launch scope can include import, matching, preparation and manual handoff without partner credentials. Supported automated submission requires a separately approved capability and a live enablement decision.

## Security and privacy

Prioritise the repository-wide static mount, tracked export handling, deployment exclusions and admin stats authorisation. Their impact in production depends on the live proxy, files and routes. Confirm those controls with the hosting owner. Use least-privilege platform, organisation, location, consultant and client permissions. Enforce owner/tenant scope in the data layer, including background workers, exports and document links. Scope staff access to assigned clients and keep client consent for submissions separate from staff access.

Establish a data inventory, retention and deletion policy, incident response, privacy notices, access/correction/export workflows and data transfer assessment. Minimise information sent to AI vendors and exclude contact/reference details unless required for the user-approved output. Document processor regions, retention and vendor terms. Review applicable Privacy Act coverage and APP 3, 5, 6, 8, 10, 11, 12 and 13 with the privacy owner. Use TLS, managed secrets, private encrypted storage and redacted logs. Treat job-ad content as untrusted input to AI. Never rely on generated text to establish a credential, claim or permission. [OAIC APP reference](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-quick-reference), [OAIC AI guidance](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/guidance-on-privacy-and-the-use-of-commercially-available-ai-products)

## Milestones and dependencies

| Milestone | Complexity | Exit evidence and dependencies |
| --- | --- | --- |
| 0 Protection and audit | Medium, external dependency | Verified local and deployed release snapshots, restored MySQL dump with reconciliation, isolated environment, branch and implementation plan. Needs hosting/DB access and deployment mapping. |
| 1 Core architecture | High | Verified career facts, responsive workflow, preferences, migration runner and owner/tenant tests. Needs MySQL staging, document storage and test identities. |
| 2 Response intelligence | High | Personal library versions and search, reviewed community examples, consent, audio fallback and claim attribution. Needs browser dictation testing and AI fixtures. |
| 3 Discovery and matching | Very high | Authorised source or import, convergence on duplicate ads, auditable score and three discovery modes. Feeds and automated discovery depend on provider approval. |
| 4 Preparation | Very high | Versioned ATS-friendly PDF/editable documents, screening and selection criteria, verified evidence and approvals. Needs document renderer and redacted evaluation dataset. |
| 5 Hybrid submission | Very high | Mobile manual handoff, verification states, mode controls and ambiguity handling. Automatic capabilities depend on provider sandbox/certification and explicit live approval. |
| 6 Agency and administration | Very high | Tenant and client isolation, tier/usage configuration, admin metrics and moderation. Seed editable AUD 49/99 agency pricing. Needs current agency data, ClickSurvey ownership, billing sandbox and migration approval. |
| 7 Testing and release | High | Device coverage, migration/rollback rehearsals, security sign-off, load/recovery tests and UAT. March 2027 is conditional on those checks and external dependencies. |

## Testing and release mechanics

Add fixture-based tests around legacy sign-in, library, templates, applications and report exports. Run migration tests with approved representative data in restricted staging and synthetic fixtures in development. Cover strict versus exploratory matching, unknown versus failed requirements, claim verification, duplicate detection, cross-tenant access, outbox retries, duplicate prevention, uncertain outcomes, revoked consent, quotas and pause. Exercise keyboard and screen readers and test touch workflow on iOS and Android from job import to manual confirmation, plus desktop layout and PDF/editable output. Simulate provider actions by default.

Maintain an immutable copy of the deployed artifact, private data and host configuration, plus a MySQL-consistent backup. Record release hash, engine version, backup timestamp, checksums, grants and key recovery ownership. Restore privately to separate infrastructure, compare schema and counts, and verify sign-in, responses, cover letters, templates and history. Use versioned releases, create a recovery point right before cutover, deploy behind feature flags and monitor database writes, auth, queue age and error rates. Roll back via flags and the previous artifact while keeping additive schema changes. Drain or pause workers, reconcile post-cutover writes and require explicit approval for any destructive restore that could overwrite them. Obtain approval before deploying to production, activating compulsory billing or enabling live automated submissions.

## Milestone 0 execution record

- Created the vitaepro-v2 development branch from version-2.00 and verified the remote branch. A dedicated local worktree isolates future edits from the current checkout.
- Verified a complete Git bundle by restoring it into a separate bare repository and running Git integrity checks. Copied and hash-verified both local environment files, both SQLite files, JSON data/counters and the outstanding untracked files outside OneDrive in an access-restricted local directory. Both copied SQLite files passed integrity checks. The root SQLite file has four application tables. The data/ SQLite file also has password_reset_tokens. This is a recovery check of local assets. The whole-workspace copy has a separate verification status.
- The original checkout contained a tracked deletion of Transfer.zip and four untracked files. They were preserved as found and excluded from the audit commit pending a determination of intent.
- Smoke-tested the baseline in another local directory on a loopback address and a system-assigned port, using disposable JSON state, no SMTP credentials and a fixture-only OpenAI key pointed at a closed local endpoint. Health, builder, dashboard and AI status returned HTTP 200. AI status reflects client configuration only. No AI request or real delivery was tested.
- Root npm ci fails because the lockfile is missing mysql2 and related resolutions. A disposable npm install allowed the smoke test. A credential-free launch fails with the tested OpenAI dependency. Fix reproducible installation and make optional integrations safe to disable before shared staging.
- Production recovery is open. Obtain access to the deployment host and authoritative MySQL source or have the hosting owner supply a verified backup through a secure channel. Capture the deployed artifact, server configuration and durable data and run a separate restoration drill. Never include secrets or records in Git. Confirm the live branch, artifact, /dashboard mapping, upstream controls and any separate agency or survey service. Complete and record this gate before Milestone 1.
