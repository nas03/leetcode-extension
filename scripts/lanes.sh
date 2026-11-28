#!/usr/bin/env bash
# Parallel driver: runs scripts/loop.sh in several git worktrees ("lanes") at once, each on
# its own branch autonomy-<lane> and restricted to its own backlog items (scripts/lanes.conf),
# then integrates the lanes into `autonomy` between rounds behind the full gate.
#
#   round = sync lanes from autonomy → run every eligible lane for LANE_ROUND_ITERS iterations
#           in parallel → merge each lane into autonomy → npm run check + npm run test:ext
#
# Quality is unchanged: every iteration is still /iterate (tests first, gate, independent
# review). The integrator adds a gate on the merged result. Never pushes.
# bash 3.2 compatible.
#
# Usage: scripts/lanes.sh setup | run | integrate | status | teardown | --help
set -u

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "lanes: not in a git repo" >&2; exit 1; }
cd "$ROOT" || exit 1
CONF="${LANES_CONF:-$ROOT/scripts/lanes.conf}"
LANES_DIR="${LANES_DIR:-$(dirname "$ROOT")/$(basename "$ROOT")-lanes}"
INTEGRATION_BRANCH="${LANES_INTEGRATION_BRANCH:-autonomy}"
LANE_ROUND_ITERS="${LANE_ROUND_ITERS:-2}"
LANE_MAX_ROUNDS="${LANE_MAX_ROUNDS:-30}"
export LOOP_TIMEOUT_SECS="${LOOP_TIMEOUT_SECS:-3600}"
LOG_DIR="$ROOT/.claude/loop/lanes"

log() { printf '[lanes %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
die() { printf '[lanes] ERROR: %s\n' "$*" >&2; exit 1; }
trim() { echo "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'; }

# Prints "name|after|items" per lane.
lanes() {
  /usr/bin/grep -v -E '^[[:space:]]*(#|$)' "$CONF" | while IFS='|' read -r n a i; do
    echo "$(trim "$n")|$(trim "$a")|$(trim "$i")"
  done
}

# item_status <BACKLOG.md> <id> → status letters of the item and its slices (e.g. "D D P")
item_status() {
  # R = Ready [ ], P = in Progress [~], D = Done [x], B = Blocked [!]
  /usr/bin/grep -E "^### \[.\] $2[a-z]? " "$1" | sed -E 's/^### \[(.)\].*/\1/' \
    | sed -e 's/^ $/R/' -e 's/^~$/P/' -e 's/^x$/D/' -e 's/^!$/B/' | tr '\n' ' '
}

# done_all <BACKLOG.md> <ids...> → 0 when every id (and each of its slices) is [x]
done_all() {
  local f="$1"; shift
  local id s
  for id in "$@"; do
    [ "$id" = "-" ] && continue
    s="$(item_status "$f" "$id")"
    [ -n "$s" ] || return 1
    case "$s" in *[!D\ ]*) return 1;; esac
  done
  return 0
}

# remaining <BACKLOG.md> <ids...> → number of Ready / In-progress items among ids
remaining() {
  local f="$1"; shift
  local id n=0 s c
  for id in "$@"; do
    s="$(item_status "$f" "$id")"
    for c in $s; do case "$c" in R|P) n=$((n + 1));; esac; done
  done
  echo "$n"
}

require_clean_root() {
  [ "$(git branch --show-current)" = "$INTEGRATION_BRANCH" ] || die "main checkout must be on $INTEGRATION_BRANCH"
  [ -z "$(git status --porcelain)" ] || { git status --short >&2; die "main checkout is dirty"; }
  if pgrep -f "scripts/loop.sh" >/dev/null 2>&1 && [ -z "${LANES_ALLOW_OTHER_LOOPS:-}" ]; then
    die "another scripts/loop.sh is running — stop it first"
  fi
}

cmd_setup() {
  require_clean_root
  mkdir -p "$LANES_DIR" "$LOG_DIR"
  lanes | while IFS='|' read -r name after items; do
    local_dir="$LANES_DIR/$name"; br="$INTEGRATION_BRANCH-$name"
    if [ ! -d "$local_dir" ]; then
      if git show-ref --verify --quiet "refs/heads/$br"; then git worktree add -q "$local_dir" "$br"
      else git worktree add -q -b "$br" "$local_dir" "$INTEGRATION_BRANCH"; fi || die "worktree add $name failed"
      log "lane $name: worktree $local_dir on $br"
    fi
    # Shared, git-ignored resources: investigation evidence and the downloaded VS Code.
    [ -e "$local_dir/handoff" ] || { [ -d "$ROOT/handoff" ] && ln -s "$ROOT/handoff" "$local_dir/handoff"; }
    mkdir -p "$ROOT/.vscode-test"
    [ -e "$local_dir/.vscode-test" ] || ln -s "$ROOT/.vscode-test" "$local_dir/.vscode-test"
    if [ ! -d "$local_dir/node_modules" ]; then
      log "lane $name: npm ci"; (cd "$local_dir" && npm ci --silent >/dev/null 2>&1) || die "npm ci failed in $name"
    fi
    [ -z "$(cd "$local_dir" && git status --porcelain)" ] || die "lane $name worktree is dirty after setup"
  done || exit 1
  log "setup complete (lanes in $LANES_DIR)"
}

# Merge autonomy into each lane branch so lanes start from the integrated state.
sync_lanes() {
  lanes | while IFS='|' read -r name after items; do
    d="$LANES_DIR/$name"
    [ -d "$d" ] || die "lane $name not set up — run: scripts/lanes.sh setup"
    (cd "$d" && [ -z "$(git status --porcelain)" ]) || die "lane $name worktree is dirty — inspect $d"
    pre="$(cd "$d" && git rev-parse HEAD)"
    if ! (cd "$d" && git merge -q --no-edit "$INTEGRATION_BRANCH" >/dev/null 2>&1); then
      (cd "$d" && git merge --abort >/dev/null 2>&1)
      die "syncing $INTEGRATION_BRANCH into lane $name conflicts — resolve by hand in $d"
    fi
    if ! (cd "$d" && git diff --quiet "$pre" HEAD -- package-lock.json 2>/dev/null); then
      (cd "$d" && npm ci --silent >/dev/null 2>&1) || die "npm ci failed in lane $name after sync"
    fi
  done || exit 1
}

cmd_integrate() {
  require_clean_root
  local before; before="$(git rev-parse HEAD)"
  local merged=0
  for spec in $(lanes | tr ' ' '#'); do
    name="${spec%%|*}"; br="$INTEGRATION_BRANCH-$name"
    git show-ref --verify --quiet "refs/heads/$br" || continue
    [ -n "$(git rev-list "HEAD..$br" 2>/dev/null)" ] || continue
    if git merge -q --no-ff --no-edit -m "merge(lanes): integrate lane $name" "$br" >/dev/null 2>&1; then
      merged=$((merged + 1)); log "integrated lane $name"
    else
      git merge --abort >/dev/null 2>&1
      die "lane $name conflicts with $INTEGRATION_BRANCH — resolve: git merge $br (lanes before it are already merged)"
    fi
  done
  [ "$merged" -gt 0 ] || { log "nothing to integrate"; return 0; }
  if ! git diff --quiet "$before" HEAD -- package-lock.json; then npm ci --silent >/dev/null 2>&1 || die "npm ci failed after integration"; fi
  [ -d node_modules ] || { npm ci --silent >/dev/null 2>&1 || die "npm ci failed"; }
  log "integration gate: npm run check"
  npm run check >"$LOG_DIR/gate-check.log" 2>&1 || die "integration gate failed: npm run check (log $LOG_DIR/gate-check.log). Merged state left in place for a fix."
  log "integration gate: npm run test:ext"
  npm run test:ext >"$LOG_DIR/gate-ext.log" 2>&1 || die "integration gate failed: npm run test:ext (log $LOG_DIR/gate-ext.log)"
  log "integration gate green at $(git rev-parse --short HEAD)"
}

cmd_status() {
  local f="$ROOT/BACKLOG.md" all=""
  echo "integration branch $INTEGRATION_BRANCH @ $(git rev-parse --short "$INTEGRATION_BRANCH")"
  lanes | while IFS='|' read -r name after items; do
    st="waiting for: $after"; done_all "$f" $after && st="eligible"
    # shellcheck disable=SC2086
    echo "  $name: $(remaining "$f" $items) open of [$items] — $st"
  done
  all="$(lanes | cut -d'|' -f3 | tr '\n' ' ')"
  orphans=""
  for id in $(/usr/bin/grep -E '^### \[( |~)\] ' "$f" | sed -E 's/^### \[.\] ([^ ]+).*/\1/'); do
    base="$(echo "$id" | sed -E 's/[a-z]$//')"
    case " $all " in *" $base "*|*" $id "*) ;; *) orphans="$orphans $id";; esac
  done
  [ -n "$orphans" ] && echo "  unassigned Ready items (add them to scripts/lanes.conf):$orphans"
  /usr/bin/grep -E '^### \[!\] ' "$f" | sed 's/^/  BLOCKED: /'
  return 0
}

cmd_run() {
  require_clean_root
  cmd_setup >/dev/null || exit 1
  mkdir -p "$LOG_DIR"
  round=0
  while [ "$round" -lt "$LANE_MAX_ROUNDS" ]; do
    round=$((round + 1))
    sync_lanes
    pids=""; started=""
    for spec in $(lanes | tr ' ' '#'); do
      name="${spec%%|*}"; rest="${spec#*|}"; after="$(echo "${rest%%|*}" | tr '#' ' ')"; items="$(echo "${rest#*|}" | tr '#' ' ')"
      # shellcheck disable=SC2086
      done_all "$ROOT/BACKLOG.md" $after || continue
      # shellcheck disable=SC2086
      [ "$(remaining "$ROOT/BACKLOG.md" $items)" -gt 0 ] || continue
      out="$LOG_DIR/round-$(printf '%02d' "$round")-$name.out"
      ( cd "$LANES_DIR/$name" && LOOP_BRANCH="$INTEGRATION_BRANCH-$name" LOOP_LANE="$name" LOOP_ITEMS="$items" \
          scripts/loop.sh --max "$LANE_ROUND_ITERS" >"$out" 2>&1; echo "exit=$?" >>"$out" ) &
      pids="$pids $!"; started="$started $name"
      sleep "${LANES_STAGGER_SECS:-20}"   # stagger start-up (npm, VS Code download lock, API burst)
    done
    if [ -z "$started" ]; then log "no eligible lane has open items — done"; break; fi
    log "round $round: lanes$started running ($LANE_ROUND_ITERS iterations each)"
    for p in $pids; do wait "$p"; done
    failed=""
    for name in $started; do
      out="$LOG_DIR/round-$(printf '%02d' "$round")-$name.out"
      log "  $name: $(/usr/bin/grep 'stopped:' "$out" | sed 's/.*stopped: //')"
      /usr/bin/grep -q '^exit=0$' "$out" || failed="$failed $name"
    done
    cmd_integrate || exit 1
    if [ -n "$failed" ]; then
      log "stopping: lane(s)$failed failed this round (logs in $LOG_DIR); integrated work is kept"
      cmd_status; exit 1
    fi
  done
  cmd_status
  log "finished after $round round(s). Nothing was pushed."
}

cmd_teardown() {
  lanes | while IFS='|' read -r name after items; do
    d="$LANES_DIR/$name"
    [ -d "$d" ] || continue
    [ -z "$(cd "$d" && git status --porcelain)" ] || { log "keeping dirty lane $name ($d)"; continue; }
    git worktree remove --force "$d" && log "removed worktree $name (branch $INTEGRATION_BRANCH-$name kept)"
  done
}

case "${1:-}" in
  setup) cmd_setup;;
  run) cmd_run;;
  integrate) cmd_integrate;;
  status) cmd_status;;
  teardown) cmd_teardown;;
  -h|--help|"") sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//';;
  *) die "unknown command: $1";;
esac
