#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
EAS_BIN="$ROOT/tools/eas-cli/node_modules/.bin/eas"
if [ ! -x "$EAS_BIN" ]; then
  EAS_BIN="$(command -v eas || true)"
fi
if [ -z "$EAS_BIN" ] || [ ! -x "$EAS_BIN" ]; then
  echo "eas-cli is not installed. Run: yarn --cwd tools/eas-cli install --frozen-lockfile" >&2
  echo "Or install it globally: npm install -g eas-cli" >&2
  exit 1
fi
if [ -z "${EXPO_TOKEN:-}" ] && [ -f "$HOME/.yify-release.json" ]; then
  EXPO_TOKEN="$(node -e "const fs=require('node:fs');try{process.stdout.write(String(JSON.parse(fs.readFileSync(process.argv[1],'utf8')).token||''))}catch{process.stdout.write('')}" "$HOME/.yify-release.json")"
  export EXPO_TOKEN
fi
node --input-type=module -e "
import {checkLivePrivacy, requiresLivePrivacyCheck} from './scripts/check-live-privacy.mjs';
if (requiresLivePrivacyCheck(process.argv.slice(1))) {
  await checkLivePrivacy();
  console.log('Live privacy policy links passed.');
}
" -- "$@"
if [ "${1:-}" = "update" ]; then
  case " $* " in
    *" --help "* | *" -h "*) ;;
    *) node scripts/check-ota-compat.mjs ;;
  esac
fi
exec "$EAS_BIN" "$@"
