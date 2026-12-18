#!/usr/bin/env bash
# 多会话浏览器启动器（Linux / Debian）。
# 与 start.bat 对应：清理 ELECTRON_RUN_AS_NODE、缺少依赖时安装、支持 smoke / smoke-restore。
set -u

cd "$(dirname "$0")" || exit 1

# 若 shell 继承了 ELECTRON_RUN_AS_NODE=1，Electron 会退化成纯 Node，必须清掉
unset ELECTRON_RUN_AS_NODE

ELECTRON_BIN="./node_modules/electron/dist/electron"

if [ ! -x "$ELECTRON_BIN" ]; then
  echo "[setup] electron runtime not found, running npm ci ..."
  npm ci || { echo "[failed] npm ci failed"; exit 1; }
fi

if [ ! -x "$ELECTRON_BIN" ]; then
  echo "[failed] electron binary missing: $ELECTRON_BIN"
  exit 1
fi

case "${1:-}" in
  smoke)
    echo "[run] smoke test - artifacts go to ./smoke/"
    rm -rf smoke
    "$ELECTRON_BIN" . --smoke
    status=$?
    if [ $status -ne 0 ]; then
      echo "[failed] see the messages above (stale processes? run: pkill -f electron; rm -rf smoke)"
      exit $status
    fi
    ;;
  smoke-restore)
    echo "[run] restore smoke - reuses ./smoke/userdata from the previous run"
    "$ELECTRON_BIN" . --smoke-restore
    ;;
  *)
    echo "[run] starting multi-profile-browser..."
    "$ELECTRON_BIN" .
    ;;
esac
