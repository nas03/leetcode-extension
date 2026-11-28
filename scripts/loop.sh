#!/usr/bin/env bash
# Unattended driver for the autonomous development loop.
# Each iteration is a fresh `claude -p "/iterate"` (new context) in dontAsk mode with the
# allowlist from .claude/settings.json. State lives in BACKLOG.md + git only.
# bash 3.2 compatible (macOS /bin/bash).
set -u

LOOP_BRANCH="${LOOP_BRANCH:-autonomy}"
LOOP_MAX_ITERATIONS="${LOOP_MAX_ITERATIONS:-15}"
LOOP_MAX_CONSECUTIVE_FAILURES="${LOOP_MAX_CONSECUTIVE_FAILURES:-3}"
LOOP_MAX_TURNS="${LOOP_MAX_TURNS:-80}"
LOOP_TIMEOUT_SECS="${LOOP_TIMEOUT_SECS:-1800}"
LOOP_SKILL="${LOOP_SKILL:-iterate}"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
DRY_RUN=0
STATUS_ONLY=0

usage() {
  cat <<EOF
Usage: scripts/loop.sh [--max N] [--dry-run] [--status] [--help]

Runs /$LOOP_SKILL repeatedly, one backlog item per fresh Claude Code session, on branch
\$LOOP_BRANCH. Never pushes. Stops on NOTHING_TO_DO, after N iterations, or after
\$LOOP_MAX_CONSECUTIVE_FAILURES consecutive failures.

Environment knobs (current value):
  LOOP_BRANCH=$LOOP_BRANCH  LOOP_MAX_ITERATIONS=$LOOP_MAX_ITERATIONS
  LOOP_MAX_CONSECUTIVE_FAILURES=$LOOP_MAX_CONSECUTIVE_FAILURES  LOOP_MAX_TURNS=$LOOP_MAX_TURNS
  LOOP_TIMEOUT_SECS=$LOOP_TIMEOUT_SECS  LOOP_SKILL=$LOOP_SKILL  CLAUDE_BIN=$CLAUDE_BIN

  --max N     iteration cap for this run (overrides LOOP_MAX_ITERATIONS)
  --dry-run   preflight only; print the command that would run
  --status    run "/$LOOP_SKILL status" once (read-only) and print the result
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --max) shift; LOOP_MAX_ITERATIONS="${1:-}";;
    --dry-run) DRY_RUN=1;;
    --status) STATUS_ONLY=1;;
    -h|--help) usage; exit 0;;
    *) echo "loop: unknown argument: $1" >&2; usage >&2; exit 2;;
  esac
  shift
done

case "$LOOP_MAX_ITERATIONS" in ''|*[!0-9]*) echo "loop: --max needs a number" >&2; exit 2;; esac

log() { printf '[loop %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
die() { printf '[loop] ERROR: %s\n' "$*" >&2; exit 1; }

# ---- preflight -------------------------------------------------------------
command -v "$CLAUDE_BIN" >/dev/null 2>&1 || die "'$CLAUDE_BIN' not found on PATH"
command -v jq >/dev/null 2>&1 || die "jq not found on PATH"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not inside a git repository"
cd "$ROOT" || die "cannot cd to $ROOT"
[ -f CLAUDE.md ] && [ -f BACKLOG.md ] || die "CLAUDE.md and BACKLOG.md must exist at the repo root"
[ -f ".claude/skills/$LOOP_SKILL/SKILL.md" ] || die "skill .claude/skills/$LOOP_SKILL/SKILL.md missing"

if [ -n "$(git status --porcelain)" ]; then
  git status --short >&2
  die "working tree is dirty. Commit or move your changes first (the loop never touches unknown work)."
fi

current="$(git branch --show-current)"
if [ "$current" != "$LOOP_BRANCH" ]; then
  if git show-ref --verify --quiet "refs/heads/$LOOP_BRANCH"; then
    git switch -q "$LOOP_BRANCH" || die "cannot switch to $LOOP_BRANCH"
  else
    git switch -q -c "$LOOP_BRANCH" || die "cannot create $LOOP_BRANCH"
    log "created branch $LOOP_BRANCH from $current"
  fi
fi
BASE_REF="$(git merge-base HEAD main 2>/dev/null || git rev-parse HEAD)"

unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT
export LOOP_BRANCH
LOG_DIR=".claude/loop/logs"
mkdir -p "$LOG_DIR"

TIMEOUT_BIN=""
if command -v timeout >/dev/null 2>&1; then TIMEOUT_BIN="timeout"
elif command -v gtimeout >/dev/null 2>&1; then TIMEOUT_BIN="gtimeout"; fi

# run_claude <prompt> <logfile> <max-turns>  → sets RC
run_claude() {
  local prompt="$1" logfile="$2" turns="$3"
  set -- "$CLAUDE_BIN" -p "$prompt" --permission-mode dontAsk --permission-prompts none \
    --max-turns "$turns" --output-format json
  if [ -n "$TIMEOUT_BIN" ]; then
    "$TIMEOUT_BIN" "$LOOP_TIMEOUT_SECS" "$@" </dev/null >"$logfile" 2>"$logfile.err"
    RC=$?
  else
    "$@" </dev/null >"$logfile" 2>"$logfile.err" &
    local pid=$! waited=0
    while kill -0 "$pid" 2>/dev/null; do
      if [ "$waited" -ge "$LOOP_TIMEOUT_SECS" ]; then kill "$pid" 2>/dev/null; sleep 2; kill -9 "$pid" 2>/dev/null; break; fi
      sleep 5; waited=$((waited + 5))
    done
    wait "$pid"; RC=$?
    [ "$waited" -ge "$LOOP_TIMEOUT_SECS" ] && RC=124
  fi
  [ -s "$logfile.err" ] || rm -f "$logfile.err"
}

# extract_marker <logfile> → prints the last ITERATION_RESULT line (or nothing)
extract_marker() {
  jq -r '.result // empty' "$1" 2>/dev/null | tr -d '\r' | /usr/bin/grep -E '^ITERATION_RESULT:' | tail -n 1
}

if [ "$DRY_RUN" -eq 1 ]; then
  log "preflight OK on branch $LOOP_BRANCH (HEAD $(git rev-parse --short HEAD))"
  log "would run: $CLAUDE_BIN -p \"/$LOOP_SKILL\" --permission-mode dontAsk --permission-prompts none --max-turns $LOOP_MAX_TURNS --output-format json"
  log "timeout: ${TIMEOUT_BIN:-built-in watchdog} ${LOOP_TIMEOUT_SECS}s · max iterations $LOOP_MAX_ITERATIONS"
  exit 0
fi

if [ "$STATUS_ONLY" -eq 1 ]; then
  f="$LOG_DIR/status-$(date '+%Y%m%d-%H%M%S').log"
  run_claude "/$LOOP_SKILL status" "$f" 15
  jq -r '.result // empty' "$f" 2>/dev/null || cat "$f"
  [ "$RC" -eq 0 ] || die "status run failed (exit $RC, log $f)"
  exit 0
fi

# ---- main loop -------------------------------------------------------------
iter=0 failures=0 done_count=0 stop_reason="iteration cap ($LOOP_MAX_ITERATIONS) reached"
total_cost=0

while [ "$iter" -lt "$LOOP_MAX_ITERATIONS" ]; do
  iter=$((iter + 1))
  n="$(printf '%03d' "$iter")"
  f="$LOG_DIR/iter-$n-$(date '+%Y%m%d-%H%M%S').log"
  before="$(git rev-parse HEAD)"
  log "iteration $iter/$LOOP_MAX_ITERATIONS → $f"

  run_claude "/$LOOP_SKILL" "$f" "$LOOP_MAX_TURNS"
  after="$(git rev-parse HEAD)"
  marker="$(extract_marker "$f")"
  is_error="$(jq -r '.is_error // false' "$f" 2>/dev/null)"
  subtype="$(jq -r '.subtype // "?"' "$f" 2>/dev/null)"
  turns="$(jq -r '.num_turns // "?"' "$f" 2>/dev/null)"
  cost="$(jq -r '.total_cost_usd // 0' "$f" 2>/dev/null)"
  total_cost="$(awk -v a="$total_cost" -v b="${cost:-0}" 'BEGIN { printf "%.4f", a + b }')"
  log "exit=$RC subtype=$subtype turns=$turns is_error=$is_error marker='${marker:-<none>}'"

  # Safety net: the agent must leave a clean tree on the loop branch.
  branch_now="$(git branch --show-current)"
  if [ "$branch_now" != "$LOOP_BRANCH" ]; then
    stop_reason="agent left the repo on branch '$branch_now' (expected $LOOP_BRANCH)"; break
  fi
  if [ -n "$(git status --porcelain)" ]; then
    stop_reason="agent left a dirty working tree (see git status; log $f)"; break
  fi

  outcome="failure"
  case "$marker" in
    "ITERATION_RESULT: NOTHING_TO_DO"*)
      stop_reason="backlog has no Ready items (NOTHING_TO_DO)"; outcome="stop";;
    "ITERATION_RESULT: DONE "*)
      if [ "$RC" -eq 0 ] && [ "$after" != "$before" ]; then outcome="progress"
      else log "DONE reported but no new commit (or non-zero exit) → counted as failure"; fi;;
    "ITERATION_RESULT: BLOCKED "*)
      log "item blocked";;
    "")
      if [ "$RC" -eq 124 ] || [ "$RC" -eq 143 ]; then log "timed out after ${LOOP_TIMEOUT_SECS}s"
      else log "no ITERATION_RESULT marker"; fi;;
    *)
      log "unexpected marker";;
  esac

  if [ "$outcome" = "stop" ]; then break; fi
  if [ "$outcome" = "progress" ]; then
    failures=0; done_count=$((done_count + 1))
    log "committed $(git log -1 --format='%h %s')"
  else
    failures=$((failures + 1))
    if [ "$failures" -ge "$LOOP_MAX_CONSECUTIVE_FAILURES" ]; then
      stop_reason="$failures consecutive iterations without progress"; break
    fi
  fi
done

# ---- summary ---------------------------------------------------------------
ready="$(/usr/bin/grep -c -E '^### \[ \]' BACKLOG.md || true)"
blocked="$(/usr/bin/grep -c -E '^### \[!\]' BACKLOG.md || true)"
echo
log "stopped: $stop_reason"
log "iterations: $iter · items done this run: $done_count · consecutive failures: $failures"
log "backlog: $ready ready, $blocked blocked · reported spend (estimate): \$$total_cost"
log "commits on $LOOP_BRANCH since $(git rev-parse --short "$BASE_REF"):"
git log --oneline "$BASE_REF..HEAD"
log "nothing was pushed. Review with: git log -p $BASE_REF..$LOOP_BRANCH"

case "$stop_reason" in
  *NOTHING_TO_DO*|"iteration cap"*) exit 0;;
  *) exit 1;;
esac
