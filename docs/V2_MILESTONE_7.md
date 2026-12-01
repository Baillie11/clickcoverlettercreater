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

## Physical-device test preview

The temporary HTTPS preview uses a dedicated synthetic MariaDB database. The preview gate and application sign-in are separate. The fixture already has a verified career profile, a personal response, and a manual vacancy. Application submissions and billing remain in test mode.

1. Open the preview in Safari on iOS and Chrome on Android. Enter the preview code, then sign in with the test account.
2. Open Career profile, edit and save a field, then open the Response library and add a fixture response. In Create Letter, add two responses, move one with the paragraph controls, and reopen the page to check the order.
3. In Job discovery, choose **All imported vacancies** if the example vacancy is outside the active threshold. Open the application workspace, review the drafts, approve a package and download it through the submission queue.
4. Repeat the main steps with VoiceOver or TalkBack. Check focus order, field names, feedback after saving and moving paragraphs, and the ZIP download. Record the phone model, OS and browser versions, and the step where any issue appears.

Use fictional account details, application text and attachments in the preview. The public HTTPS endpoint passes through an access gate and carries no production records.

## Isolated API load test

Run `node scripts/isolated-load.js http://127.0.0.1:<port>` against a fresh, disposable MariaDB-backed app. The runner creates twelve synthetic users. Each gets a verified profile, six personal responses and six imported vacancies. The workload combines profile, response, tracker and job discovery reads. One in ten requests is an application draft write in the mixed phases.

| Concurrent clients | Duration | Traffic | Requests | Requests/s | p95 | p99 | Errors |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 10 | 10 s | Reads | 23,263 | 2,323.2 | 6.8 ms | 11.2 ms | 0 |
| 40 | 30 s | Mixed | 29,015 | 965.5 | 59.9 ms | 71.3 ms | 0 |
| 100 | 30 s | Mixed | 19,513 | 647.4 | 216.0 ms | 255.9 ms | 0 |

The isolation check verified all 4,852 acknowledged draft writes by owner, with no duplicates and each status still Draft. At 100 concurrent clients, the job listings route had the highest p95 at 265.7 ms. The benchmark used the Windows development host with eight logical processors and MariaDB 11.4.14. App, database and generator shared the host. Traffic stayed on loopback and bypassed the phone preview. The results provide a local benchmark with a small synthetic dataset.

## Sustained test with realistic candidate histories

Run `node scripts/isolated-load.js http://127.0.0.1:<port> --sustained` against a fresh local MariaDB-backed instance. Use a separate instance from the phone preview. The runner creates 192 synthetic candidates through the app API with verified profiles, four occupations, different skills and locations, and three cohort sizes. Vacancy counts range from 18 to 95 per candidate, responses from 16 to 80, and existing applications from 12 to 65 across four statuses. The workload rotates through all candidate accounts.

The schedule uses a 30-second read warmup, five consecutive one-minute mixed-traffic windows at 60 concurrent clients, a one-minute peak at 120, and a 45-second recovery at 20. Mixed traffic is 90% reads and 10% draft writes. The runner records request counts, error counts, throughput and p95/p99 by window and route. It reads each candidate's tracker after the run to check that every acknowledged draft is present exactly once, has the Draft status, and is visible only to its owner.

The 29 November 2026 run seeded 192 verified profiles, 6,816 vacancy links, 5,728 responses and 4,584 existing applications. All 367,568 requests completed without errors across the 7-minute 15-second schedule. The owner-by-owner audit verified all 32,630 new drafts. The app and database were stopped after verification.

| Phase | Concurrent clients | Requests | Requests/s | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Warmup | 20 | 41,224 | 1,373.0 | 21.6 ms | 27.5 ms |
| Minute 1 | 60 | 65,839 | 1,096.1 | 79.7 ms | 100.5 ms |
| Minute 2 | 60 | 62,759 | 1,044.6 | 80.9 ms | 99.1 ms |
| Minute 3 | 60 | 46,104 | 767.4 | 121.2 ms | 153.1 ms |
| Minute 4 | 60 | 43,848 | 729.7 | 115.0 ms | 137.5 ms |
| Minute 5 | 60 | 42,775 | 711.4 | 121.4 ms | 152.7 ms |
| Peak | 120 | 38,543 | 640.4 | 273.5 ms | 330.9 ms |
| Recovery | 20 | 26,476 | 587.8 | 50.7 ms | 64.0 ms |

At fixed concurrency, throughput fell from 1,096.1 to 711.4 requests per second as the workload added drafts. The jobs listing endpoint had the highest peak-window p95 at 346.6 ms. The tracker reads and serializes each candidate’s full application history, and jobs discovery scores and sorts matching records before pagination. These are code paths to profile separately. This run did not isolate either as the cause of the throughput decline.

The app, MariaDB and the generator shared one Windows host. Sampled app and MariaDB working sets peaked at 233.1 MiB and 158.8 MiB. Timing includes loopback transport and response parsing in the generator. The workload covers candidate API reads and draft writes. Hosting latency, document exports and external integrations require separate performance validation.

## Discovery and tracker performance follow-up

Job discovery prepared and tokenized the same candidate evidence again for every listing. It now prepares evidence once per owner request, reuses requirement decisions across listings, and retrieves the profile and job preferences in one database query. A 95-source local comparison returned identical search, threshold, ranking and pagination results in 12 cases. The in-process benchmark took 849 ms before and 321 ms after for 160 iterations.

The tracker query used an owner index followed by a filesort. MariaDB's plan on populated synthetic data uses `vp_applications_owner_date` and drops the filesort when that index is available. Apply the existing admin migration command to create this index idempotently. The tracker continues returning all owner records for its existing callers.

The MySQL session check now joins the session and user lookup. The suspension check remains a separate indexed query. An initial combined join scanned the customer state table because the archived and test schemas have different encodings for user and customer IDs. That implementation was discarded before the full rerun.

The unchanged 7-minute 15-second workload used the same 192 candidates and seed counts. It completed **193,093 requests with zero errors**. The audit verified **17,314 new drafts**, with one row per acknowledged write, Draft status, and owner-only visibility. The archived V1 database smoke check ran the index migration twice, preserved all 28 legacy checksums, and verified draft reads, submission confirmation, account suspension and session revocation.

| Phase | Concurrent clients | Requests/s | p95 |
| --- | ---: | ---: | ---: |
| Warmup | 20 | 662.9 | 50.7 ms |
| Minute 1 | 60 | 471.9 | 163.9 ms |
| Minute 2 | 60 | 457.9 | 170.6 ms |
| Minute 3 | 60 | 454.4 | 177.3 ms |
| Minute 4 | 60 | 412.6 | 189.5 ms |
| Minute 5 | 60 | 410.5 | 190.6 ms |
| Peak | 120 | 391.7 | 401.5 ms |
| Recovery | 20 | 373.5 | 72.0 ms |

The sustained run delivered lower absolute throughput than the earlier run. Other host processes shared CPU during this measurement, so the cross-run difference cannot be attributed to the patch alone. The full-history tracker response also grows as drafts accumulate. The index removes the sort, while fetching and serializing the full result remains proportional to the number of owner records.

A same-session check alternated the baseline and updated app in four five-second windows at 20 concurrent clients against one synthetic database. It seeded 60 vacancies and 100 drafts for each of 20 candidates and split reads between the jobs list and tracker. Both builds used the same database indexes for this check. The baseline delivered 135–136 requests/s and the updated build delivered 196–210 requests/s. Job listing p95 fell from 215.6–227.9 ms to 132.0–154.9 ms. Tracker p95 fell from 152.2–154.8 ms to 108.2–123.2 ms. The index effect was verified separately by the query plans.
