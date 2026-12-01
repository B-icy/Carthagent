import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PACKAGES = [
  ['plugins/rewards-core', '@carthagent/voyages-rewards-core'],
  ['plugins/cloud-provider-core', '@carthagent/cloud-provider-core'],
  ['plugins/pi-cloud', '@carthagent/pi-cloud'],
  ['plugins/opencode-cloud', '@carthagent/opencode-cloud'],
  ['plugins/codex-rewards', '@carthagent/codex-rewards'],
  ['plugins/pi-rewards', '@carthagent/pi-rewards'],
  ['plugins/rewards', '@carthagent/opencode-rewards'],
];

function manifest(dir) {
  return JSON.parse(readFileSync(new URL(`../${dir}/package.json`, import.meta.url), 'utf8'));
}

for (const [dir, expectedName] of PACKAGES) {
  test(`${expectedName} is publishable with provenance metadata`, () => {
    const json = manifest(dir);
    assert.equal(json.name, expectedName);
    assert.equal(json.license, 'MIT');
    assert.deepEqual(json.repository, {
      type: 'git',
      url: 'git+https://github.com/B-icy/Carthagent.git',
      directory: dir,
    });
    assert.deepEqual(json.publishConfig, { access: 'public' });
    assert.equal(json.files.includes('LICENSE'), true);
    assert.equal(json.engines.node, '>=22.19.0');
  });
}

test('published OpenCode rewards package uses the host plugin runtime and owns its TUI runtime', () => {
  const json = manifest('plugins/rewards');
  assert.equal(json.dependencies['@opencode/plugin'], undefined);
  assert.equal(typeof json.devDependencies['@opencode/plugin'], 'string');
  for (const dependency of ['@opentui/core', '@opentui/solid', 'solid-js', '@carthagent/voyages-rewards-core']) {
    assert.equal(typeof json.dependencies[dependency], 'string', dependency);
  }
});

test('published Pi and Codex rewards packages carry only their runtime dependencies', () => {
  const pi = manifest('plugins/pi-rewards');
  assert.deepEqual(Object.keys(pi.dependencies), ['@carthagent/voyages-rewards-core']);
  assert.equal(pi.peerDependencies['@earendil-works/pi-coding-agent'], '*');
  assert.equal(pi.peerDependenciesMeta['@earendil-works/pi-coding-agent'].optional, true);

  const codex = manifest('plugins/codex-rewards');
  assert.equal(codex.dependencies, undefined);
  assert.equal(codex.bin['codex-rewards'], './bin/codex-rewards.mjs');
});
