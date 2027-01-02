#!/usr/bin/env bash
# Starts the meter and the long runs of the new pool study on their own, so that they outlive the terminal. Starting it twice does nothing.
#
#   engine/newpools/all.sh start      # starts, or goes on after a stop
#   engine/newpools/all.sh status     # how far everything is
#   engine/newpools/all.sh stop       # stops only what this script started
#
# Every program saves its work in parts and goes on with the next one. All of them ask the one meter, which holds the limit for everything together.
set -u
cd "$(dirname "$0")/../.."
DIR="${METER_DIR:-$HOME/.cache/flash-lab-newpools}"; LOG="$DIR/logs"; mkdir -p "$LOG"
STOP_AT=7800000; BIG=300000000 # bytes. Node cannot read a file of more than 512 MB as one text, and the meter does that when it starts
say() { sed -u -E 's#(https?|wss?)://[^ "]+#<rpc>#g' >> "$LOG/$1.log"; }
mark() { echo "$(date -u +%FT%TZ) $*" | say steps; }
# A step that is finished leaves a file. One that fails is tried again three times.
step() {
  local name="$1"; shift
  [ -e "$LOG/$name.done" ] && return 0
  for n in 1 2 3 4; do
    mark "$name starts"
    if node "$@" 2>&1 | say "$name"; [ "${PIPESTATUS[0]}" = 0 ]; then touch "$LOG/$name.done"; mark "$name is finished"; return 0; fi
    mark "$name stopped with an error"; sleep 30
  done
  return 1
}
meter() {
  while true; do
    # The meter holds all kept answers in memory. The pools in the saved lines do not need them any more, so a large file is put aside.
    [ -f "$DIR/answers.jsonl" ] && [ "$(stat -c %s "$DIR/answers.jsonl")" -gt $BIG ] && mkdir -p "$DIR/old-answers" && mv "$DIR/answers.jsonl" "$DIR/old-answers/$(date -u +%Y%m%dT%H%M%SZ).jsonl"
    node --max-old-space-size=6000 engine/newpools/meter.js > >(say meter) 2>&1 &
    local pid=$!
    while kill -0 $pid 2>/dev/null; do
      sleep 20
      [ -f "$DIR/answers.jsonl" ] && [ "$(stat -c %s "$DIR/answers.jsonl")" -gt $BIG ] && { mark "the meter puts its kept answers aside"; kill $pid; wait $pid; }
    done
    sleep 3
  done
}
trips() {
  step robinhood-L --max-old-space-size=6000 engine/newpools/run.js robinhood L $STOP_AT || return
  step robinhood-0 --max-old-space-size=6000 engine/newpools/run.js robinhood 0 $STOP_AT
  step robinhood-2L --max-old-space-size=6000 engine/newpools/run.js robinhood 2L $STOP_AT
}
lists() {
  step base-liquidity --max-old-space-size=3000 engine/newpools/pool-events.js base
  step base-v4 --max-old-space-size=3000 engine/newpools/base-older.js v4
  step robinhood-swaps --max-old-space-size=3000 engine/newpools/swaps.js robinhood
  [ -e "$LOG/base-liquidity.done" ] && step base-swaps --max-old-space-size=3000 engine/newpools/swaps.js base
}
case "${1:-}" in
  run) # only from start
    exec 9> "$DIR/all.lock"; flock -n 9 || exit 0
    echo $$ > "$DIR/all.pid"; mark "start"
    meter 9>&- & M=$!
    sleep 8
    trips 9>&- & T=$!
    lists 9>&- & L=$!
    wait $T $L; mark "everything is finished or stopped"; kill $M; kill -- -$$ ;;
  start)
    if ! flock -n "$DIR/all.lock" true; then echo "already running"; exit 0; fi
    setsid nohup systemd-inhibit --what=sleep:idle:handle-lid-switch --who=flash-lab --why="new pool study" --mode=block setsid --wait "$PWD/engine/newpools/all.sh" run < /dev/null 2>&1 | say start &
    sleep 2; flock -n "$DIR/all.lock" true && echo "did not start, see $LOG/start.log" || echo "started" ;;
  stop)
    if flock -n "$DIR/all.lock" true; then echo "not running"; else kill -- "-$(cat "$DIR/all.pid")" && echo "stopped"; fi ;;
  status)
    flock -n "$DIR/all.lock" true && echo "NOT RUNNING" || echo "running"
    tail -n 3 "$LOG/steps.log" 2>/dev/null
    for p in L 0 2L; do f="$DIR/scout/robinhood-$p.jsonl"; [ -f "$f" ] && echo "robinhood F + $p: $(cut -c1-75 "$f" | sort -u | wc -l) pools saved"; done
    for d in "events/base 2398 liquidity of the new pools on Base" "older/base-v4 2800 older V4 pools on Base" "swaps/robinhood 473 first swaps on Robinhood Chain" "swaps/base 2398 first swaps on Base"; do set -- $d; n=$(ls "$DIR/$1" 2>/dev/null | grep -c 'gz$'); m=$2; shift 2; echo "$*: $n of $m parts"; done
    for f in "$LOG"/robinhood-L.log; do [ -f "$f" ] && tail -n 1 "$f"; done
    curl -s -m 5 http://127.0.0.2:8549/ | grep -oE '"(total|limit)":[0-9]+' | tr '\n' ' '; echo ;;
  *) echo "start, status or stop" ;;
esac
