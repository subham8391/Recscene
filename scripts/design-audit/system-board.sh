#!/bin/zsh
# Usage: system-board.sh <Board> <out-dir> — renders design/system/boards/<Board>.html (dark and light) headlessly,
# screenshots both and dumps the dark inventory to <out-dir>/<Board>.json for compare.mjs.

B=$1; OUT=$2; mkdir -p $OUT
ROOT=$(cd "$(dirname $0)/../.." && pwd)
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for theme in dark light; do
  pkill -f "remote-debugging-port=9333" 2>/dev/null || true; sleep 0.5
  q=""; [ $theme = light ] && q="?light"
  "$CHROME" --headless=new --window-size=1280,887 --hide-scrollbars --remote-debugging-port=9333 --user-data-dir=/tmp/claude-501/chrome-probe --no-first-run "file://$ROOT/design/system/boards/$B.html$q" >/dev/null 2>&1 &
  until curl -s http://127.0.0.1:9333/json >/dev/null 2>&1; do sleep 0.3; done; sleep 2
  PORT=9333 node $(dirname $0)/cdp-shot.mjs "$B.html" $OUT/$B-$theme.png
  [ $theme = dark ] && node $(dirname $0)/probe.mjs 9333 "$B.html" body $OUT/$B.json
  pkill -f "remote-debugging-port=9333"
done
