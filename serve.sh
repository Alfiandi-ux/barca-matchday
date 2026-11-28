#!/usr/bin/env bash
# Jalankan FCB Matchday di server lokal.
set -e
cd "$(dirname "$0")"

PORT="${1:-8080}"

echo ""
echo "  FCB MATCHDAY — Tracker FC Barcelona"
echo "  ----------------------------------"
echo "  Buka: http://localhost:${PORT}"
echo "  Hentikan dengan Ctrl+C"
echo ""

python3 -m http.server "$PORT" --bind 0.0.0.0
