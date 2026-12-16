#!/usr/bin/env bash
# Runs the database tests against a local PostgreSQL (port 5499, socket /tmp/pg).
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -h /tmp/pg -p 5499 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists quiz_test" >/dev/null
$P -c "create database quiz_test" >/dev/null
$P -d quiz_test -f supabase/tests/supabase_stub.sql 2>&1 | grep -v wal_level | grep -v HINT || true
for f in supabase/migrations/*.sql; do $P -d quiz_test -f "$f"; done
$P -d quiz_test -f supabase/tests/game_flow_test.sql
