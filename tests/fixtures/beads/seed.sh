#!/usr/bin/env bash
# Builds the synthetic store behind relationships/*.json. Run it only with a disposable HOME and an empty
# working folder, offline, never in a real project:
#   BD=/path/to/bd-1.4.2 bash seed.sh
# See README.md for what each issue stands for and for the reads that follow.
set -euo pipefail
bd() { "$BD" "$@" >/dev/null; }
new() { # new <name> <parent or -> [create flags]
  local name=$1 parent=$2; shift 2
  bd create --id "tb-$name" --title "Task $name" "$@"
  [ "$parent" = - ] || bd update "tb-$name" --parent "tb-$parent"
}
needs() { bd dep add "tb-$1" "$2" -t "${3:-blocks}"; }

export BD_DISABLE_METRICS=1 BD_DISABLE_EVENT_FLUSH=1 DOLT_DISABLE_EVENT_FLUSH=1 DO_NOT_TRACK=1
bd init --prefix tb --non-interactive
bd config set status.custom "triage:active,review:wip,parked:frozen,shipped:done"
new epic - -t epic -p 1; new outside - -p 0; new near - -t epic; new lone -
new a epic -p 1 -l api,core -a alice; new b epic; new two epic; needs two tb-a; needs two tb-b
new reopened epic; new after-reopened epic; needs after-reopened tb-reopened; bd close tb-reopened; bd reopen tb-reopened
new done epic; new after-done epic; needs after-done tb-done; bd close tb-done
new needs-outside epic; needs needs-outside tb-outside
new sub epic -t epic; needs sub tb-outside; new sub-child sub; new sub-deep sub-child
new rel epic; needs rel tb-a related; needs rel tb-outside discovered-from
new rlt epic; bd dep relate tb-rlt tb-b; new trk epic; needs trk tb-a tracks
new spawn epic; new sp1 spawn; new sp2 spawn
new wait-all epic --waits-for tb-spawn; new wait-any epic --waits-for tb-spawn --waits-for-gate any-children
new spawn2 epic; new s21 spawn2; new s22 spawn2
new wait-any2 epic --waits-for tb-spawn2 --waits-for-gate any-children; new wait-all2 epic --waits-for tb-spawn2; bd close tb-s21
new spawn3 epic; new s31 spawn3; new wait-all3 epic --waits-for tb-spawn3; bd close tb-s31
new cond epic; needs cond tb-a conditional-blocks; new cond2 epic; needs cond2 tb-done conditional-blocks
new claimed epic; bd update tb-claimed --claim; new after-claimed epic; needs after-claimed tb-claimed
new deferred epic; bd defer tb-deferred; new deferred-date epic; bd defer tb-deferred-date --until 2099-01-01; new past epic
new late epic -t epic; new late-child late; new late-deep late-child; bd defer tb-late --until 2099-01-01
new human epic; bd gate create --type=human --blocks tb-human --title Approve
new timer epic; bd gate create --type=timer --timeout=1s --blocks tb-timer --title Timer
new timer2 epic; bd gate create --type=timer --timeout=900000h --blocks tb-timer2 --title Long
new pin epic; new after-pin epic; needs after-pin tb-pin; bd update tb-pin -s pinned
for state in blocked hooked review parked triage shipped; do new "st-$state" epic; bd update "tb-st-$state" -s "$state"; done
new after-shipped epic; needs after-shipped tb-st-shipped
new ext epic; needs ext external:other:cap; new miss epic; needs miss zz-123
new extp epic; needs extp external:other:cap; new extp-child extp
new missp epic; needs missp zz-9; new missp-child missp
new gone epic; new after-gone epic; needs after-gone tb-gone; bd delete tb-gone --force
new mol epic -t molecule
new wblk epic; needs wblk tb-a; bd update tb-wblk -s in_progress
# Last: any later normal command would wake it, so only the --readonly reads may follow.
bd defer tb-past --until "$(date -u -d '+3 seconds' +%Y-%m-%dT%H:%M:%SZ)"; sleep 4
