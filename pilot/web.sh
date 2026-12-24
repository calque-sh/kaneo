#!/bin/sh
cd "$(dirname "$0")/../apps/web" || exit 1
export VITE_API_URL=http://localhost:1337 VITE_CALQUE_URL=http://127.0.0.1:8797/
[ -n "$WITHOUT_CALQUE" ] && unset VITE_CALQUE_URL
exec node_modules/.bin/vp dev --port 5173 --strictPort --host localhost
