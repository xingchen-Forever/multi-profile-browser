#!/usr/bin/env bash
# 多会话浏览器启动器（Linux / Debian）。
# 用法: ./start.sh [--native-titlebar] [Chromium/Electron 开关...] [smoke|smoke-restore]
#   默认窗口模式 = 隐藏系统标题栏 + titleBarOverlay；
#   --native-titlebar = 上一版行为（系统原生标题栏 + 默认应用菜单），用于卡顿对比；
#   其它 -- 开头的开关原样透传给 Electron，例如 --disable-gpu、--enable-logging。
# 与 start.bat 对应：清理 ELECTRON_RUN_AS_NODE、缺少依赖时安装、支持 smoke / smoke-restore。
set -u

cd "$(dirname "$0")" || exit 1

# 若 shell 继承了 ELECTRON_RUN_AS_NODE=1，Electron 会退化成纯 Node，必须清掉（只清理，不设置新变量）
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

MODE=""
EXTRA=()
for arg in "$@"; do
  case "$arg" in
    --native-titlebar) EXTRA+=(--native-titlebar) ;;
    --*) EXTRA+=("$arg") ;; # 其余 Chromium/Electron 开关原样透传，如 --disable-gpu、--enable-logging
    smoke|smoke-restore) MODE="$arg" ;;
    *) echo "[warn] ignoring unknown argument: $arg" ;;
  esac
done

run_electron() {
  "$ELECTRON_BIN" . "$@" ${EXTRA[@]+"${EXTRA[@]}"}
}

if [ "$MODE" = "smoke" ]; then
  echo "[run] smoke test - artifacts go to ./smoke/"
  rm -rf smoke
  run_electron --smoke
  status=$?
  if [ $status -ne 0 ]; then
    echo "[failed] see the messages above (stale processes? run: pkill -f electron; rm -rf smoke)"
    exit $status
  fi
elif [ "$MODE" = "smoke-restore" ]; then
  echo "[run] restore smoke - reuses ./smoke/userdata from the previous run"
  run_electron --smoke-restore
else
  echo "[run] starting multi-profile-browser..."
  run_electron
fi
