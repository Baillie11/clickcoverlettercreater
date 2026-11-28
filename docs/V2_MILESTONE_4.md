# Milestone 4 application preparation

From Job discovery, choose Prepare application on a vacancy. The workspace shows missing or conflicting requirements and lets the candidate draft a résumé and cover letter from usable career evidence in a saved profile. Candidates can select up to eight private responses and attest that they describe their own experience. Suggestions are limited to eligible responses of up to 1,200 characters. Drafts preserve the wording of candidate evidence. Community guides, private attachments and reference details are excluded.

Optional OpenAI assistance ranks supplied evidence for résumés and cover letters after separate consent. It receives bounded excerpts with common contact strings removed and limited job requirements. It returns evidence IDs only. Draft content comes from those source excerpts and the local formatter. The application can also draft using local ranking alone.

## Selection criteria, screening and supporting files

Enter the employer's exact questions, one per line, or use the archived advertisement's listed essential requirements to start the selection criteria list. Save up to 12 questions per section. Selection criteria drafts can suggest excerpts from matching candidate evidence. Screening answers begin blank and must be completed by the candidate. Both sections allow the candidate to edit each answer, inspect evidence suggestions and approve the complete current version. A change to the questions requires a fresh draft and review. Earlier versions remain in history.

Choose up to five private career files and download them for review in the workspace. Each file can be up to 5 MB. File selection does not duplicate stored contents. Removing a file from the career profile makes any package that selects it unavailable for export until the candidate updates and reapproves the package.

## Version approval, final review and exports

Each edit or regeneration creates a version scoped to the candidate and vacancy. Approval applies to the exact latest version, and an edit to one component leaves the others' approvals in place. The required set is the résumé, cover letter and any configured question sections. Individual versions approved earlier remain accessible in history.

After approving the required components, review their exact versions and supporting files and explicitly approve the assembled package. Earlier résumé and cover letter approvals remain valid. Existing documents require this final package confirmation to unlock ZIP export. Changes to questions, file selections or required document versions invalidate the package confirmation.

The approved ZIP contains editable RTF documents and the selected original files. Internal evidence, matching data and review metadata stay in the workspace. Individual approved versions can also be saved as PDF through the browser's A4 print view. Package approval records the candidate's review and leaves submission to the candidate.

## Isolated migration and verification

Use the loopback-only migration command documented in Milestone 1. Migrations 011 and 012 add package and version tables. Migrations 013 and 014 extend the document kind enum and add package review state. The earlier checksummed migrations are unchanged. Application rollback retains these tables and their data.

The isolated MariaDB rehearsal reuses a local production backup restore with synthetic candidate accounts. It verifies legacy checksums, question and answer validation, exact-version approval, cross-account attachment protection, ZIP contents and invalidation after changes. Browser checks cover the workflow at mobile and desktop widths. AI ranking uses a simulated provider, and production remains outside the runtime.
