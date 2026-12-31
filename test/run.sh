#!/usr/bin/env bash
# Offline end-to-end test: starts the mock API and the test site, then drives headless Chrome.
# usage: test/run.sh [path/to/chrome]   (or set CHROME; Chrome / Chromium 116+, e.g. Chrome for Testing)
# Also needs python3, node 22+ and openssl (for the throwaway certificate of the Google Docs stand-in).
set -euo pipefail
cd "$(dirname "$0")/.."
chrome="${1:-${CHROME:-}}"
if [[ -z "$chrome" ]]; then
  echo "usage: test/run.sh <path/to/chrome>  (or set CHROME)" >&2
  exit 2
fi
out=test/out
rm -rf "$out" && mkdir -p "$out"
servers=()
trap 'kill "${servers[@]}" 2>/dev/null || true' EXIT
mock_port="${MOCK_PORT:-18080}"
site_port="${SITE_PORT:-18081}"
docs_port="${DOCS_PORT:-18443}"
python3 -I test/mock_openai.py "$mock_port" "$out/mock.log" &
servers+=($!)
python3 -I test/serve_site.py "$site_port" test/site &
servers+=($!)
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=docs.google.com \
  -keyout "$out/key.pem" -out "$out/cert.pem" >/dev/null 2>&1
python3 -I test/mock_docs.py "$docs_port" "$out/cert.pem" "$out/key.pem" &
servers+=($!)
sleep 1
MOCK_PORT="$mock_port" SITE_PORT="$site_port" DOCS_PORT="$docs_port" \
  node test/cdp_test.mjs "$chrome" extension "$out/result.json"
