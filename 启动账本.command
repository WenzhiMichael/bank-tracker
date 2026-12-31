#!/bin/zsh
set -e
cd "${0:A:h}"
if curl --silent --fail --max-time 2 'http://127.0.0.1:3000/api/dashboard' >/dev/null 2>&1; then
  open 'http://127.0.0.1:3000'
  exit 0
fi
if ! command -v node >/dev/null; then
  echo '请先安装 Node.js 24 LTS，然后重新打开此文件。'
  read -k 1
  exit 1
fi
if [[ ! -d node_modules ]]; then
  npm install --no-audit --no-fund
fi
# Rebuild when there is no build yet, or the code changed since the last one.
if [[ ! -f .next/BUILD_ID ]] || [[ -n "$(find app components lib proxy.ts next.config.ts package.json -newer .next/BUILD_ID -print -quit)" ]]; then
  NEXT_TELEMETRY_DISABLED=1 npm run build
fi
(sleep 2; open 'http://127.0.0.1:3000') &
NEXT_TELEMETRY_DISABLED=1 npm start
