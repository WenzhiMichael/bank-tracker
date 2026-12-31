#!/bin/zsh
# 关闭在 3000 端口运行的账本。双击运行；之后双击「启动账本.command」即可打开新版。
pids=$(lsof -tiTCP:3000 -sTCP:LISTEN)
if [[ -z "$pids" ]]; then
  echo '账本没有在运行（3000 端口空闲）。'
else
  kill ${=pids}
  for i in {1..10}; do
    lsof -tiTCP:3000 -sTCP:LISTEN >/dev/null || break
    sleep 0.5
  done
  if lsof -tiTCP:3000 -sTCP:LISTEN >/dev/null; then
    echo '账本没有正常退出，请再运行一次。'
  else
    echo '账本已关闭。'
  fi
fi
sleep 2
