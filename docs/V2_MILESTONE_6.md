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

Agency billing and licensing, reporting extensions and further ClickSurvey work remain later Milestone 6 increments. This increment does not modify the deployed application or any production database.
