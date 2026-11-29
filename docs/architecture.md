# Architecture

## Runtime pipeline

1. **Configuration** — account URLs, collection filters, product catalog, browser profile, and local data directory.
2. **Browser adapter** — persistent Playwright context, account navigation, date/filter selection, raw export, and material detail inspection.
3. **Collection state** — append-only JSONL records per material plus SQLite task and export metadata.
4. **Content enrichment** — product catalog matching, hook/offer/CTA extraction, and evidence fields.
5. **Reporting** — enhanced workbooks, cross-account summary, script performance workbook, and HTML visualization.

## Design choices

- Raw exports are immutable. Enrichment is written to a separate workbook.
- Script extraction is DOM-first. Local video OCR is an optional, evidence-preserving fallback.
- Product names and aliases live in user-managed JSON, not in source code.
- Account IDs and direct URLs live in a local ignored config file.
- A final report is generated only after every configured account/filter unit completes.

## Main modules

| Module | Responsibility |
|---|---|
| src/browser/ | Playwright navigation, export, script collection, OCR fallback |
| src/workflow/controller.ts | Serial orchestration, resume, retry and completion gates |
| src/content/ | Product recognition and content structure enrichment |
| src/excel/ | Raw-to-enhanced merge and final workbook generation |
| src/report/ | Script performance workbook and HTML report |
| src/db.ts | SQLite task and export state |
| src/config.ts | Environment and local JSON configuration |

## State model

A material result is stored as one JSONL record. Terminal outcomes include success, platform no data, user skipped, and unresolved failure. The controller reuses terminal results where their account and material identity match, and retries only the missing or stale work.

## Security boundaries

- Credentials are resolved from Windows Credential Manager when explicitly configured.
- Runtime data, local account configuration, and product catalogs are excluded from Git.
- Logs and reports must not contain passwords, Cookies, tokens, or signed download URLs.
