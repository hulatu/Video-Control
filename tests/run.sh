#!/bin/zsh
# 运行 Video-Fullscreen 的自动回归测试。
# 依赖 ego-browser：https://github.com/hulatu/ego-browser（或按你的安装方式）
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
sed "s#__ROOT__#${ROOT}#g" "$ROOT/tests/run.js" | ego-browser nodejs
