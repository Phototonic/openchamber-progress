# Beads fixtures

Synthetic data for the tests that read Beads issues. Nothing here is real project data.

`relationships/*.json` holds the replies of `bd` 1.4.2 to the five fixed reads (`BEADS_COMMANDS` in `shared/beads.ts`), byte for byte, with `BD_JSON_ENVELOPE=1` and `BEADS_MAX_ROWS=0`. The four `--readonly` replies are the same bytes with 1.4.0 and 1.4.1, and from a private copy of the store. `seed.sh` builds the store. Gate ids, times and the released build's own commit differ in a new store; nothing else does.

One epic, `tb-epic`, holds a case for every row of the support table in `docs/contracts.md`; `EXPECTED` in `tests/backend/beads-contract.test.ts` names the state of each issue. Tests classify the replies at a fixed later time, so the timer that ran out and the date that passed stay that way.

`waits-for/*.json` are the list, ready and blocked replies of 1.4.2 for a second store: `bd init --prefix wf`, then `bd import import.jsonl`. It covers spawners that are open, closed or pinned, and links that also block on the spawner, which only `bd`'s formulas and imports can make.

Run `bd` only on a store made for the test, offline, with a disposable home folder and metrics off, never on a real one: even `--readonly` locks and rewrites the store.
