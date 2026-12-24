#!/bin/sh
# Kaneo's API on the pilot's database.
cd "$(dirname "$0")" || exit 1
. ./env.sh
cd ../apps/api || exit 1
export KANEO_CLIENT_URL=http://localhost:5173 KANEO_API_URL=http://localhost:1337
DATABASE_URL="postgresql://postgres:$(cat "$state/postgres-password")@localhost:25491/kaneo"
AUTH_SECRET="$(cat "$state/auth-secret")"
export DATABASE_URL AUTH_SECRET CALQUE_GRANT_KEY_FILE="$state/grant-key.pem"
exec node_modules/.bin/tsx src/index.ts
