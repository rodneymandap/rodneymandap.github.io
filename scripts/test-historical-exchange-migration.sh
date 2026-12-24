#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to a disposable PostgreSQL database}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file "$root/__tests__/sql/historical-exchange-rates-fixture.sql"
psql --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction \
  --file "$root/drizzle/0017_historical_exchange_rates.sql" \
  --file "$root/__tests__/sql/historical-exchange-rates-assertions.sql" \
  "$DATABASE_URL"

if psql --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction \
  --file "$root/__tests__/sql/historical-exchange-rates-failing-migration.sql" \
  "$DATABASE_URL"; then
  echo "Expected the simulated failed migration to roll back." >&2
  exit 1
fi

psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file "$root/__tests__/sql/historical-exchange-rates-assertions.sql"
