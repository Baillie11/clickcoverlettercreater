#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/home/clickeco/vitaepro.com.au"
NODE_BIN="/opt/alt/alt-nodejs20/root/usr/bin/node"
PROCESS_PATTERN="^${NODE_BIN} server.js$"

if ! pgrep -u clickeco -f "${PROCESS_PATTERN}" >/dev/null; then
  cd "${APP_DIR}"
  nohup "${NODE_BIN}" server.js >> standalone.log 2>&1 </dev/null &
fi
