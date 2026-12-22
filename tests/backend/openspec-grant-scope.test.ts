import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { hostPackageVersion } from '../../scripts/host-package-version.ts';
import { expectedHost } from '../../scripts/host-releases.ts';

// The host decides whether a service may start the executables it declares. It makes the declared list part of the service's approval scope and
// compares scopes for equality: an installation approved for a release that declared another list, or none, has no effective service grant for this release until
// the new scope is reviewed, and the approval of the new scope is effective. This is checked against the host's own scope code from an extracted
// host package, never against a copy of its rules. The package is not part of this repository: supply `install.js` of an isolated, unmodified
// supported host package through `AGENT_PROGRESS_HOST_MODULE`. Without it the case reports "not run" and nothing is claimed; with it, a wrong,
// unloadable or unsupported module fails the case.

const DECLARED = ['openspec', 'bd', 'node', 'taskkill'];

test('the host treats an earlier service approval as ineffective for the declared executables, and an approval of the new scope as effective', { timeout: 10_000 }, async t => {
  const supplied = process.env.AGENT_PROGRESS_HOST_MODULE;
  if (!supplied) return t.skip('not run: supply an isolated host install.js via AGENT_PROGRESS_HOST_MODULE');
  assert.ok(path.isAbsolute(supplied), 'explicit absolute host installer path required');
  const moduleFile = realpathSync(supplied);
  assert.equal(hostPackageVersion(moduleFile), expectedHost(), `OpenChamber ${expectedHost()} host package required`);
  const resolve = createRequire(moduleFile).resolve;
  const sibling = (name: string) => pathToFileURL(path.join(path.dirname(moduleFile), name)).href;
  const [sdk, schemas, grant] = await Promise.all([
    import(pathToFileURL(resolve('@openchamber/sdk')).href),
    import(pathToFileURL(resolve('@openchamber/sdk/schemas')).href),
    import(sibling('grant-scope.js')),
  ]);

  // The host's own parser reads the committed manifest as the candidate, and the same manifest without the declaration as the earlier release.
  const rawPackage = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  const withExec = (exec: string[] | undefined) => {
    const manifest = JSON.parse(rawPackage);
    manifest.openchamber.contributes.service.permissions = exec === undefined ? {} : { exec };
    const parsed = schemas.parseManifestJson(JSON.stringify(manifest));
    assert.equal(parsed.ok, true, JSON.stringify(exec));
    return parsed.manifest.contributes;
  };
  const committed = schemas.parseManifestJson(rawPackage);
  assert.equal(committed.ok, true);
  const contributions = committed.manifest.contributes;
  assert.deepEqual(contributions.service.permissions, { exec: DECLARED }, 'the committed manifest declares exactly the executables');
  const requested = sdk.requestedGuestCapabilities(contributions), newScope = grant.guestGrantScope(contributions);
  assert.ok(requested.includes('service'));
  assert.deepEqual([...newScope.service.exec], [...DECLARED].sort(), 'the scope lists the declared executables');

  // Releases before OpenSpec reading declared none; the ones from there to 1.13 declared the list without `bd`.
  for (const released of [undefined, DECLARED.filter(name => name !== 'bd')]) {
    const earlier = withExec(released);

    // The permissions asked for by name are the same: only the service's scope changed, so the host asks again without any new capability.
    const previousGrants = sdk.requestedGuestCapabilities(earlier);
    assert.deepEqual(requested, previousGrants, 'the declared capabilities are unchanged');
    const oldScope = grant.guestGrantScope(earlier);
    // The earlier approval no longer holds for the service; every other grant it carried still does.
    const oldGrants = grant.effectiveGrants(previousGrants, oldScope, newScope);
    assert.ok(!oldGrants.includes('service'), 'the earlier approval is not effective for the new scope');
    assert.deepEqual(oldGrants, previousGrants.filter((name: string) => name !== 'service'));
  }
  // Approving the new scope makes it effective.
  assert.ok(grant.effectiveGrants(requested, newScope, newScope).includes('service'), 'an approval of the new scope is effective');
  // The comparison is on the list, not on how it is spelled: the same executables in another order are the same scope, any other list is not.
  assert.ok(grant.effectiveGrants(requested, newScope, grant.guestGrantScope(withExec([...DECLARED].reverse()))).includes('service'));
  for (const other of [['openspec'], ['openspec', 'node', 'taskkill'], [...DECLARED, 'sh']]) {
    assert.ok(!grant.effectiveGrants(requested, newScope, grant.guestGrantScope(withExec(other))).includes('service'), JSON.stringify(other));
  }
});
