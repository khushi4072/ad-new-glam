#!/bin/sh
# Same database checks CI runs, against a local Postgres.
#   PGHOST=localhost PGUSER=postgres npm run db:test
# Creates and drops a throwaway database called glamourr_test.
set -e
DB=glamourr_test
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
for f in supabase/tests/00_supabase_stub.sql supabase/schema.sql supabase/schema.sql supabase/seed.sql supabase/tests/10_security_and_checkout.sql; do
  psql -v ON_ERROR_STOP=1 -q -d $DB -f "$f"
done
psql -q -d postgres -c "drop database $DB"
