#!/bin/sh
# What Calque needs in Kaneo's database, then accounts and tasks to look at.
# Kaneo's API must be running: it created the tables, and the seed uses it.
set -eu
cd "$(dirname "$0")"
. ./env.sh
{
  cat schema.sql publication.sql
  cat <<SQL
CREATE ROLE calque_pilot LOGIN REPLICATION PASSWORD '$(cat "$state/calque-password")';
GRANT CREATE ON DATABASE kaneo TO calque_pilot;
GRANT CREATE, USAGE ON SCHEMA public TO calque_pilot;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  project, task, "column", label, external_link, task_link, member_profile TO calque_pilot;
SQL
} | docker exec -i "$database" psql -U postgres kaneo -qAt -v ON_ERROR_STOP=1
PILOT_DATABASE="$database" node seed.mjs
