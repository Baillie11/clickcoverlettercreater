# Milestone 4 application preparation

Choose Prepare application on a vacancy in Job discovery. The preparation workspace shows missing or conflicting requirements for the vacancy, then lets the candidate generate a résumé, a cover letter or both. A saved career profile with usable career evidence is required. The candidate may select up to eight private personal responses and explicitly attest they describe their own experience. Relevance ranking helps choose excerpts for the two drafts. Suggestions are limited to eligible responses of up to 1,200 characters. Community guides and reference details are excluded from draft evidence.

The composer uses reviewed profile excerpts and preserves source wording when describing experience, skills and qualifications. It tailors the selection and ordering to the vacancy, preserves the supplied employment chronology and uses a single-column plain-text layout with conventional résumé headings. Contact information comes from the career profile. The default draft uses local scoring. Optional OpenAI assistance requires separate consent and may reorder only supplied evidence IDs. The request includes bounded excerpts with common contact strings removed, plus limited job requirements. It does not send identity fields, references, attachments or full advertisements. The AI response supplies IDs only. It cannot author document text.

Missing or conflicting job requirements remain visible for review. They do not generate inferred applicant claims. A manual document approval acknowledges that version's accuracy and does not attest eligibility or initiate an application. The matching rules, thresholds and manual application links remain available in Job discovery.

## Versions and exports

Each change or regeneration produces a new version under the same candidate and vacancy. The draft records the selected evidence excerpts, source identifiers, job details, ranking type and career profile revision. Editing leaves the original evidence history intact and marks the version as edited. Approval applies to the exact current version. Changing one document leaves the other document's approval in place. The workspace is Approved when both current versions have been approved.

Every approved version can be reviewed and exported. Editable export is RTF. PDF uses an approved-version print page with A4 layout and the browser's Save as PDF option. Preview and export are account-scoped. The workspace is separate from existing application history and has no live submission integration. Selection criteria, screening answers, supporting document packaging and a consolidated approval queue are later work.

## Isolated database and verification

Run the same loopback-only migration command as Milestone 1. Two additive migrations create the package and version tables. Rolling back the application leaves both new tables and their contents available for recovery. Verify migration checksums and rehearsal before any later production rollout.

The MariaDB rehearsal uses a fresh local restore and checks all 28 original tables after migration and startup. Tests cover grounded composition, candidate isolation, unverified and foreign evidence, concurrent writes, exact-version approvals, history, RTF export and PDF rendering and the review workflow at mobile and desktop widths. AI ranking is tested with a stubbed provider. Production credentials, services and workers are excluded.
