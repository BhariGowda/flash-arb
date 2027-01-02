#!/usr/bin/env bash
# The runs that came after all.sh, on their own like the ones there: the second look at Robinhood Chain, the hook check, and the two long lists of Base.
#
#   engine/newpools/more.sh start      # starts, or goes on after a stop. Starting it twice does nothing
#   engine/newpools/more.sh status     # how far everything is, costs nothing
#   engine/newpools/more.sh stop       # stops only what this script started
#
# It uses the meter of all.sh. When that one is gone for a while, because all.sh is finished or was stopped, it starts the same meter itself.
set -u
cd "$(dirname "$0")/../.."
DIR="${METER_DIR:-$HOME/.cache/flash-lab-newpools}"; LOG="$DIR/logs"; mkdir -p "$LOG"
STOP_AT=7800000; BIG=300000000; PARTS=2800
say() { sed -u -E 's#(https?|wss?)://[^ "]+#<rpc>#g' >> "$LOG/$1.log"; }
mark() { echo "$(date -u +%FT%TZ) $*" | say more; }
# A step that is finished leaves a file. One that fails is tried again after two minutes, because the free nodes refuse requests for a while.
step() {
  local name="$1"; shift
  [ -e "$LOG/$name.done" ] && return 0
  for n in $(seq 40); do
    mark "$name starts"
    if node --max-old-space-size=4000 "$@" 2>&1 | say "$name"; [ "${PIPESTATUS[0]}" = 0 ]; then
      if tail -n 1 "$LOG/$name.log" | grep -q 'stopped at the budget'; then mark "$name stopped at the budget"; return 1; fi
      touch "$LOG/$name.done"; mark "$name is finished"; return 0
    fi
    mark "$name stopped with an error"; sleep 120
  done
  return 1
}
answers() { curl -s -m 20 -o /dev/null http://127.0.0.2:8549/; }
meter() {
  local away=0
  while true; do
    sleep 20
    if answers; then away=0; continue; fi
    away=$((away + 1)); [ $away -lt 4 ] && continue
    away=0; mark "no meter answers, so this script starts it"
    [ -f "$DIR/answers.jsonl" ] && [ "$(stat -c %s "$DIR/answers.jsonl")" -gt $BIG ] && mkdir -p "$DIR/old-answers" && mv "$DIR/answers.jsonl" "$DIR/old-answers/$(date -u +%Y%m%dT%H%M%SZ).jsonl"
    node --max-old-space-size=6000 engine/newpools/meter.js > >(say meter) 2>&1 &
    local pid=$!
    while kill -0 $pid 2>/dev/null; do
      sleep 20
      [ -f "$DIR/answers.jsonl" ] && [ "$(stat -c %s "$DIR/answers.jsonl")" -gt $BIG ] && { kill $pid; wait $pid; away=3; }
    done
  done
}
robinhood() {
  step more-robinhood-L engine/newpools/run.js robinhood L $STOP_AT & local a=$!
  step more-refused engine/newpools/refused.js robinhood && step more-refused-swaps engine/newpools/refused.js robinhood swaps; local b=$?
  wait $a && [ $b = 0 ] && step more-refused-pools engine/newpools/refused.js robinhood pools
}
# The first swaps belong to all.sh. This script only takes them over when nobody has worked on them for two minutes.
swaps() {
  local quiet=0
  while [ ! -e "$LOG/base-swaps.done" ]; do
    if pgrep -f '^node .*newpools/swaps.js base' > /dev/null; then quiet=0; else quiet=$((quiet + 1)); fi
    [ $quiet -ge 6 ] && { step base-swaps engine/newpools/swaps.js base; return; }
    sleep 20
  done
}
base() {
  step base-v4 engine/newpools/base-older.js v4 & local a=$! # its own node, from the first part on
  swaps && step base-v4-back engine/newpools/base-older.js v4 base.pocket back # the other node helps from the last part on, once it is free
  wait $a && [ -e "$LOG/base-swaps.done" ] && { step check-older engine/newpools/check-lists.js older; step check-swaps engine/newpools/check-lists.js swaps; }
}
case "${1:-}" in
  run) # only from start
    exec 9> "$DIR/more.lock"; flock -n 9 || exit 0
    echo $$ > "$DIR/more.pid"; mark "start"
    meter 9>&- & M=$!
    robinhood 9>&- & R=$!
    base 9>&- & B=$!
    wait $R $B; mark "everything is finished or stopped"; kill $M; kill -- -$$ ;;
  start)
    if ! flock -n "$DIR/more.lock" true; then echo "already running"; exit 0; fi
    setsid nohup systemd-inhibit --what=sleep:idle:handle-lid-switch --who=flash-lab --why="new pool study" --mode=block setsid --wait "$PWD/engine/newpools/more.sh" run < /dev/null 2>&1 | say more-start &
    sleep 2; flock -n "$DIR/more.lock" true && echo "did not start, see $LOG/more-start.log" || echo "started" ;;
  stop)
    if flock -n "$DIR/more.lock" true; then echo "not running"; else kill -- "-$(cat "$DIR/more.pid")" && echo "stopped"; fi ;;
  status)
    flock -n "$DIR/more.lock" true && echo "NOT RUNNING" || echo "running"
    tail -n 4 "$LOG/more.log" 2>/dev/null
    n() { ls "$DIR/$1" 2>/dev/null | grep -c 'gz$'; }
    parts() { ls "$DIR/$1" 2>/dev/null | grep 'gz$' | cut -d- -f1,2 | sort -u | wc -l; } # a part that was read for two lists of pools counts once
    for s in more-robinhood-L more-refused more-refused-swaps more-refused-pools base-swaps base-v4 check-older check-swaps; do [ -e "$LOG/$s.done" ] && echo "$s: finished" || echo "$s: not finished"; done
    echo "Robinhood Chain, second look: $(tail -n 1 "$LOG/more-robinhood-L.log" 2>/dev/null)"
    echo "real swaps of the pools that refuse us: $(parts refused-swaps/robinhood) of 473 parts"
    echo "older V4 pools on Base: $(n older/base-v4) of $PARTS parts"
    echo "first swaps on Base: $(n swaps/base) of 2398 parts"
    curl -s -m 20 http://127.0.0.2:8549/ | grep -oE '"(total|limit)":[0-9]+' | tr '\n' ' '; echo ;;
  *) echo "start, status or stop" ;;
esac
