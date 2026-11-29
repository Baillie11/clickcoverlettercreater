# Milestone 6 agency hierarchy and permissions

The platform Super Administrator works from /dashboard/agencies. Existing independent admin sign-in and CSRF protection apply. The super administrator can create an organisation, invite administrators and revoke administrator access while leaving at least one administrator active. Invitations bind to an existing candidate account ID and email and expire after seven days. The invitee accepts or declines inside their candidate workspace. The system sends no emails. The current candidate login does not independently verify email ownership, so agency operators must verify the account belongs to the intended person before inviting it. Verified account onboarding remains a prerequisite for wider rollout.

| Role | Permissions in this increment |
| --- | --- |
| Platform Super Administrator | Create organisations and manage their administrators through the independently authenticated platform console. |
| Organisation Administrator | Create locations and groups, manage organisation staff and clients, and assign consultants to clients within a shared unit. |
| Location or Group Manager | Manage consultants and clients and their assignments in the manager's own unit. |
| Employment Consultant | See assigned clients. Read a limited career and application-status summary only while the client has granted access. |
| Client | Accept invitations, see their own assignments and grant or withdraw sharing for each consultant. |

Each account has at most one active membership per organisation. Location managers, consultants and clients are placed in one location or group per membership. Revocation removes agency access and related assignments while preserving the person's own account and data. To change a role or location, revoke the old membership and issue a new invitation. Clients must grant fresh consent for any new assignment. The agency activity log captures invitation, membership, assignment, consent and successful summary access events.

The delegated view is read-only. It includes selected career fields and recent application statuses. The API does not expose profile identity fields, references, private files, response text, application notes or package contents. It grants no editing, approval or submission permissions. Staff should treat the shared career text as private because it can contain details the client entered in free text.

## Local migration and remaining work

Migrations 018–023 add organisations, units, members, invitations, assignments and audit events. The legacy agencies, agency_members and agency_responses tables stay intact. Their roles and consent have not been mapped into new memberships, so existing legacy records grant no new privileges. Application rollback retains the additive tables. Test using the loopback migration runner and synthetic organisational memberships in a local database restore.

The test commercial and feedback extensions below use the same agency roles. The deployed application and production databases are unchanged.

## Agency test billing and licence enforcement

The platform super administrator edits agency test plans at /dashboard/operations. The initial plans are Starter at AUD 49/month and Growth at AUD 99/month. Plan prices, availability, capacity and shared-summary entitlements are editable. The default seat and unit limits are demonstration values. A purchase snapshots the selected plan revision for one test month. Editing a plan affects subsequent test purchases. The org administrator uses the Agency workspace to simulate success or decline and to cancel a licence. Transactions are idempotent by organisation and request ID.

Only agencies that explicitly activate a test licence are subject to its limits in test mode. Licence checks cover adding locations and groups, accepting staff/client invitations, and delegated summary access. A cancelled or expired test licence blocks those actions pending reactivation. Existing records stay available and client access revocation remains available. No checkout, card details, payment provider, real invoices, automatic renewal or compulsory billing are involved.

Test writes require VP_AGENCY_TEST_MODE=true, NODE_ENV=development, HOST=127.0.0.1, MYSQL_HOST=127.0.0.1 and an isolated vitaepro_test or vitaepro_restore database, optionally with a test suffix.

## Reporting and ClickSurvey

The independently authenticated Operations page shows aggregate organisation and membership counts, agency test licences, vacancies, generated documents, preparation, manual submission, simulated verification and integration configuration. Existing individual analytics remain available on the admin dashboard. Daily AI call and token counters and preparation server failures are aggregated by Brisbane date. Cost appears only when both AUD-per-million environment rates (VP_AI_INPUT_AUD_PER_MILLION and VP_AI_OUTPUT_AUD_PER_MILLION) are configured and the provider supplied usage. It is an estimate, and there is no retroactive usage backfill.

The agency simulation supports onboarding and consultant-support triggers. Both require an active opted-in client and respect email suppression. Support also requires current consultant sharing consent. Queueing is deduplicated per organisation, client and trigger. Dispatch rechecks eligibility and records accepted or suppressed outcomes locally without opening a connection to ClickSurvey. The existing live event-delivery path keeps its separate activation flags.

The test completion endpoint is /dashboard/integrations/clicksurvey-test. In the isolated configuration, set CLICKSURVEY_TEST_WEBHOOK_SECRET to a distinct secret of at least 32 characters. Fixtures send an eventId, a surveyId of test-agency:agency_onboarding or test-agency:agency_support, the type survey.completed, and an optional rating from one to five. Sign the exact raw body with HMAC-SHA256 over timestamp, a dot and the body, using the timestamp and signature headers from the existing ClickSurvey contract. The handler rejects stale signatures, conflicting replays and additional identity fields. Completions are aggregated separately from live results and carry no client or invitation identifier.

Migrations 024–029 add the plan catalogue, test licences and ledger, agency feedback queue and operations counters. The isolated rehearsal tests migrations, role and tenant enforcement, simulated billing, consent withdrawal, signed callbacks and mobile and desktop views. Live billing and ClickSurvey delivery require a separately authorised rollout.
