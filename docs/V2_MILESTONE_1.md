# Milestone 1 career profile

The career profile is available from the candidate navigation at /career-profile.html. It uses the existing candidate login and application shell. The editable profile covers contact details, career history, qualifications, references, supporting document notes, multiple career directions and discovery preferences. Saving requires explicit confirmation. An optimistic revision protects two sessions from overwriting each other.

Résumé details can be entered manually, pasted, uploaded as plain text, or loaded from a résumé already parsed by the legacy profile on the same device. The candidate reviews the exact text before consenting to AI extraction. The provider returns a draft and the endpoint does not persist it. The candidate selects fields, edits them if needed and explicitly verifies the result before saving. Direct AI extraction from binary PDF and DOCX is not part of this milestone. Those files can be stored as private attachments.

Documents are downloaded as attachments through an owner-scoped endpoint. The payload is encrypted with AES-256-GCM using a deployment key and per-document context. The database keeps file names, sizes and timestamps as metadata. Set CAREER_DOCUMENT_KEY to a separately managed 32-byte hex key in the isolated application environment to enable uploads and downloads. Keep the key in the recovery plan. Maximum size is 5 MB and the limit is ten documents per owner. The current checks recognise basic file signatures. Production rollout requires malware screening, database storage encryption and a key rotation and deletion plan.

## Data and permissions

The two checksummed SQL migrations add career profiles, career documents and the migration ledger. They retain existing identifiers and do not backfill private browser state or modify the 28 legacy tables. The CLI targets a loopback database named vitaepro_test or vitaepro_restore, with optional underscore suffix. Supply VP_LOCAL_DB_USER and VP_LOCAL_DB_PASSWORD through the local environment and run:

```text
node scripts/career-migrate.js vitaepro_test <local-port>
```

Run the candidate server against that same isolated MySQL-compatible database with HOST=127.0.0.1 and USE_MYSQL=true. A missing AI key leaves manual profile editing enabled and disables AI requests. Keep production environment files, credentials and workers outside the test runtime. Runtime tests can be run with npm test. The integration drill can be repeated with a fresh private restore and synthetic candidate identities.

Candidate ownership is resolved from the existing bearer session. Request fields cannot select a different owner. All document and profile queries scope by that owner. The distinct production admin auth remains in place. The career workflow currently grants no delegated staff access. A future grant must bind organisation, permitted role and explicit client assignment, and it must be independently verified at every read, write and document download. No legacy agency or administration membership grants access automatically.

Rollback uses the preceding application release while retaining the additive tables and their data. The local migration scripts contain no drop operation. Before a later approved release, rehearse that rollback with any new data present and record whether it needs to be surfaced through a compatibility path.

## Reconciliation and verification

Removed the legacy automatic startup cleanup that could clear notes and turn draft rows into submitted applications. New saved letters begin as drafts. Users can explicitly confirm submission from the application dashboard. Existing recorded statuses and notes remain in storage.

The isolated drill uses MariaDB 11.4.14 and a fresh production backup restore. It verifies all 28 legacy tables, applies the new migrations twice, compares content checksums after app startup, and checks candidate and admin access. Synthetic accounts exercise profile confirmation, stale concurrent writes, cross-owner isolation and encrypted attachment round trips. Chromium runs the profile and résumé review flow at 390 px and 1280 px. Résumé extraction uses a fixture response during testing. Existing production workers and external services remain disabled throughout.
