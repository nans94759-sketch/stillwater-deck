#!/bin/zsh
set -e
cd "$(dirname "$0")"

if [ ! -d "dist" ] || [ ! -d "dist-server" ]; then
  echo "首次启动，正在构建前端与本地服务..."
  pnpm build
fi

URL="http://127.0.0.1:4318"
echo "正在启动个人总控面板：$URL"
(sleep 1.2 && open "$URL") &
NODE_ENV=production node dist-server/server/index.js
