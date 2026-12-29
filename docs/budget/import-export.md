# Budget import and export

The Budget Tracker **Settings → Import & Export** section provides a full JSON
backup for restoring a budget and CSV/TSV tools for migration and analysis.
Backup and export files contain sensitive financial information; store them
securely and share them only with people you trust.

## Native backup and restore

- Native backups use JSON with format `budget-tracker-backup`, schema version
  `1`. They include accounts, category groups and categories, monthly
  assignments, transaction and transfer history (including recorded currency
  conversions), savings goals, recurring rules and occurrences, loan
  schedules, and budget preferences.
- User IDs, credentials, OAuth grants, and server secrets are not exported.
  Restore ignores owner IDs and assigns new database IDs while remapping
  relationships within the backup.
- Restore is supported only for an empty budget, including the app's untouched
  starter categories. It will not replace or merge with a populated budget.
  Review the preview and explicitly confirm before applying it.
- Import runs atomically. A failed restore leaves the budget unchanged.
  Repeating the same confirmed batch does not duplicate its records. Canceling
  or clearing the preview makes no changes.
- Version and record references are checked before restore. Unsupported schema
  versions and missing references must be corrected before import.

The export includes opening-balance adjustments and stored FX snapshots, not
just the current account totals. Category availability and credit-card payment
reserves are recalculated from assignments and ledger activity; reported
available values from external files are shown for comparison and are not
applied a second time.

## CSV and TSV

Transaction CSV export has columns `Date`, `Account`, `Payee`, `Category`,
`Kind`, `Amount`, `Currency`, and `Destination account`. Monthly budget CSV
export has `Month`, `Category Group`, `Category`, `Budgeted`, `Activity`, and
`Available`. These files are intended for analysis and migration, not as
lossless backups. The generic import wizard accepts one CSV/TSV at a time and
lets you map transaction or monthly-budget columns, correct account/category
names and types, and select currency and locale. Imported availability and
activity values are preview-only; assignments and transactions determine the
restored balances.

YNAB migration requires the plan/budget export and transaction register export
together. The adapter accepts CSV or TSV, recognizes combined or separate
category group/category fields, and normalizes them through the same preview and
restore path as generic imports. Review account types, category mappings,
transfer matches, and balance/available comparisons before confirming. The
adapter reports that YNAB exports do not include category targets or notes;
recurring rules and loan schedules are also not restored by this adapter and
must be set up manually.

Locale-specific dates and number separators are interpreted using the selected
locale. Missing or ambiguous transfer matches are called out for review.
Possible duplicate rows are identified in the preview and are skipped by
default, with an option to include rows that are genuinely distinct but
otherwise identical. Imports are limited to 20 MB total. Files are read in the
browser and are not retained by the application after clearing the preview.

YNAB support is limited to the documented plan/register CSV/TSV layouts handled
by the current adapter and synthetic regression fixtures; compatibility with
other apps or untested YNAB export variations is not claimed. Other applications
can be tried through generic column mapping. Document/PDF extraction and
automated bank sync are not part of this feature.
