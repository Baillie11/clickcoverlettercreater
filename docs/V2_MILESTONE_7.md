# Milestone 7 isolated release rehearsal

The rehearsal used the 28 November 2026 V1 database backup and archived application, a separate loopback MariaDB 11.4.14 instance, and the `vitaepro-v2` branch. All interactive writes used synthetic accounts. Submission, billing, AI and survey scenarios used local simulations or fixtures. Production was outside the rehearsal.

## End-to-end verification

The automated Node suite passed 26 tests. A loopback smoke test completed 64 authenticated reads, eight at a time, with 22 ms p95. This measures one local run on the restored snapshot.

- Chromium at 390 px and 1280 px covered career profile and résumé review, the response library and builder, discovery, document preparation, PDF generation, approval packages, the manual submission queue and agency views.
- API checks covered candidate ownership and encrypted attachments, response moderation, duplicate detection, matching thresholds, approvals and archive contents, submission confirmation and tracking, and simulated Autopilot receipts and quotas. Agency checks covered role, unit and tenant boundaries, consent revocation, test licensing and billing, reporting, and signed ClickSurvey feedback.

## Migration and recovery

1. Restore the V1 snapshot into a fresh isolated schema. Compare its table inventory and row counts to the dump and run `CHECK TABLE`. Record the count and checksum for each legacy table before upgrading.
2. Boot the archived V1 application against the isolated schema. Create a synthetic login, private response and application draft with notes. Stop V1 and take a consistent, restricted pre-cutover database snapshot.
3. Apply the loopback migrations documented in [Milestone 1](V2_MILESTONE_1.md). Apply them a second time and verify the ledger contains 29 entries. Boot V2 and confirm all 28 legacy table checksums are unchanged. Confirm the V1 fixture can sign in and retrieve its response and draft. Write a new personal response and verified profile in V2.
4. For a code rollback, stop V2 and its workers and retain the upgraded schema. Prepare a separate copy of the archived runtime. Use `node scripts/rollback-v1-guard.js archived-server.js guarded-server.js` and install the generated server file in that copy. Keep the original archive intact. The guard disables the archived crowd endpoint because it can serve responses from other accounts.
5. Boot guarded V1 on the upgraded schema. The rehearsal confirmed that the original draft and notes, plus private responses written in V1 and V2, were readable by their owner. A second account could not read the owner's responses. The guarded crowd endpoint returned 401 without a session and an empty list with a session. A response written during rollback was visible after returning to V2. The additive table checksums and the verified V2 profile survived the round trip.
6. For database recovery, restore the pre-cutover snapshot into a separate empty schema. The rehearsal confirmed all 28 table checksums matched the pre-cutover state. This recovery point excludes later writes. Keep the upgraded schema available for reconciliation and resolve which later writes can be replayed before switching databases.

## Mobile usability and accessibility

The candidate workflows were exercised in Chromium at a 320 CSS pixel touch viewport and a 1280 pixel desktop viewport. Automated axe-core checks covered the rendered profile, library, discovery, application preparation, submission queue, submission simulation and agency screens. Keyboard checks exercised skip links and the cover-letter builder. The builder was also tested without dragging, using touch and keyboard controls to move edited paragraphs and checking that the resulting order survived a reload.

The legacy candidate header now wraps without covering the content on narrow screens. Full-screen mobile notices were removed from the builder, tracker and AI tools. The builder announces paragraph moves, retains focus on the move control, and supplies larger tap targets. Signed-out screens keep the underlying page out of the tab sequence and move focus to the active sign-in or password reset form.

## V1 browser-cache guard

Prepare the guarded assets alongside the guarded server before exposing the V1 fallback. Run the helper against the archived files and write to new paths in a separate staging copy.

| Mode | Archived input | Install generated output as |
| --- | --- | --- |
| `server` | `server.js` | `server.js` |
| `builder` | `script.js` | `script.js` |
| `dashboard` | `dashboard.js` | `dashboard.js` |
| `page` | `app.html`, `profile.html`, `dashboard.html`, `ai-tools.html` | Each corresponding HTML filename |

Use `node scripts/rollback-v1-guard.js <mode> <archived-file> <new-output-file>`. The page mode changes the asset URLs so a reload fetches the guarded scripts. Verify those URLs on the target host, including through any proxy, and reload already-open tabs before resuming use.

The guarded builder removes the old unscoped `responses` key, leaves other stored data in place and reads the signed-in user's responses from the same-origin API. It does not fall back to cached private responses. The V1 dashboard defers browser-only letter migration while the guard is active, leaving those letters in browser storage. The isolated browser test seeded a synthetic stale response and checked an authenticated account, an empty response list, a failed response request and a dashboard-first visit. The cached text was neither shown nor uploaded.

The V2 dashboard also used the old response key when importing browser-only letters. It now resolves referenced paragraphs through the signed-in user's response endpoint. Imports with unresolved references are left in browser storage for review.

## Remaining release checks

V1 cannot display V2-only features or record V2 version history for legacy edits. Keep the rollback window short and review any shared-table writes made during it.

Physical iOS and Android walkthroughs with VoiceOver and TalkBack, accessibility and user acceptance sign-off, production-scale load testing, and live integration and hosting validation remain open. The browser audit covers the rendered states exercised in the isolated workflows.
