#!/bin/zsh
# 独立浏览器目录，不更改系统网络设置。仅地图服务使用直连。
set -eu
profile="$HOME/Library/Application Support/XinyangMapBrowser"
umask 077
mkdir -p "$profile"
proxy=()
settings=$(scutil --proxy)
host=$(awk '/HTTPSProxy :/{print $3;exit}' <<< "$settings")
port=$(awk '/HTTPSPort :/{print $3;exit}' <<< "$settings")
if [[ "$host" == 127.0.0.1 && "$port" == <-> ]] && grep -q 'HTTPSEnable : 1' <<< "$settings"; then
  proxy=("--proxy-server=http://$host:$port" "--proxy-bypass-list=*.amap.com;*.autonavi.com")
fi
exec "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --user-data-dir="$profile" --no-first-run --no-default-browser-check \
  "${proxy[@]}" \
  "http://localhost:3001/?year=2025"
