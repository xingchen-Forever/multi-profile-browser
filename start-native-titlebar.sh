#!/usr/bin/env bash
# 上一版窗口模式启动器（系统原生标题栏 + 保留默认应用菜单），用于与当前 overlay 版对比卡顿。
# 通过命令行参数 --native-titlebar 传给主进程（不设置任何环境变量）；其余逻辑复用 start.sh。
set -u

cd "$(dirname "$0")" || exit 1

exec ./start.sh --native-titlebar "$@"
