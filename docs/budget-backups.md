# Budget Tracker backups

## Native JSON format

Budget Tracker exports a UTF-8 JSON file named `budget-tracker-backup-YYYY-MM-DD.json`. Version 1 has a `format` identifier, a `schema_version`, an export timestamp, and a `data` object containing accounts, category groups, categories, transactions, monthly assignments, budget preferences, recurring series and occurrences, loan schedules, and savings goals.

The export includes account balances as the transactions and opening/reconciliation entries that produce them. Transaction records retain source and destination amounts, currency conversion snapshots, reserve eligibility, transfer effects, and recurring links. During restore, all record IDs are remapped and their account, category, group, and recurring references are updated. The database recreates system-managed credit-card payment categories and maps their imported references to the new category IDs.

Exports are scoped by the signed-in user's database access policies. They do not contain owner IDs, credentials, authentication tokens, OAuth grants, or MCP access records. Treat a downloaded backup as sensitive financial information and keep it somewhere secure.

## Restore behavior and limitations

Settings accepts native Budget Tracker JSON backups using schema version 1. It checks the file format, required collections, record IDs, duplicate records, and cross-record references, then displays counts and calculated account balances before offering restore. Invalid files and unsupported versions cannot be restored.

Restore requires explicit confirmation and is limited to an empty budget. A new budget containing only the untouched starter categories is treated as empty; those starter rows are replaced by the reviewed backup. Existing budget data is not merged, overwritten, or deleted. The restore runs as one authenticated database operation, derives ownership from the current session, verifies database constraints, and rolls back all changes if any record fails.

Preferences are restored with the backup. System-managed credit-card payment categories are recreated for each imported credit-card account; their IDs may differ from the source backup, and their assignments are linked to the recreated categories. An import into an occupied budget is rejected.

Uploaded file contents are parsed in the browser and are sent to the database only after the user confirms restore. The application does not retain the uploaded file.

## Not supported by this format

Version 1 is for lossless Budget Tracker backup and restore. The Settings workflow does not currently import or export CSV/TSV, or import YNAB files. It does not promise compatibility with other budgeting applications. Targets, notes, and supported records are retained only when they exist in the native backup; external-app omissions cannot be reconstructed.
