# OpenSpec fixtures

Synthetic data for the tests that read OpenSpec changes. Nothing here is real project data.

- `roots/<name>/` holds one synthetic project root each (a folder that contains `openspec/`). `stores/shared-specs/` is a standalone store that is registered only inside a disposable data folder.
- `pins/<release>/<set>/*.json` holds the replies of one OpenSpec release to the fixed list of reads, sanitised: the root is `/workspace/sample`, the run folder is `<run>`, a store is `<store>` and the install folder is `<install>`. A pin set is a root name (or `name+condition` for a root read under a runtime-only condition), `global`, or `store-<id>`.
- `standin/openspec.js` is the recording stand-in. `tests/backend/openspec-fixture.ts` copies it into a temporary global npm layout, replays the pins, and records every call.
- `../openspec-real/<release>/` holds one `package.json` and `package-lock.json` per tested release. Install a release only with `npm ci --ignore-scripts --no-audit --no-fund`, never globally.

Conditions that cannot be committed (an unreadable file, an oversized file, links, a linked `openspec` entry) are applied to a temporary copy by the helper. Files in a copied root get one fixed modification time, so replies never vary.

Regenerate the pins (the only step that reaches the npm registry), then check that a second run is byte for byte the same:

```sh
node --experimental-strip-types scripts/openspec-fixtures.ts regenerate
node --experimental-strip-types scripts/openspec-fixtures.ts check
node --experimental-strip-types scripts/openspec-fixtures.ts compare
```

The real command only ever runs from a run folder that holds a link to a copied root's `openspec` folder (or nothing), with disposable home, configuration, data and state folders, telemetry and update checks off, and a filtered search path.
