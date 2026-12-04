import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const dryRun = process.argv.includes('--dry-run');
const packages = [
  ['plugins/rewards-core', '@carthagent/voyages-rewards-core'],
  ['plugins/cloud-provider-core', '@carthagent/cloud-provider-core'],
  ['plugins/pi-cloud', '@carthagent/pi-cloud'],
  ['plugins/opencode-cloud', '@carthagent/opencode-cloud'],
  ['plugins/codex-rewards', '@carthagent/codex-rewards'],
  ['plugins/pi-rewards', '@carthagent/pi-rewards'],
  ['plugins/rewards', '@carthagent/opencode-rewards'],
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
}

function manifest(dir) {
  return JSON.parse(readFileSync(new URL(`../${dir}/package.json`, import.meta.url), 'utf8'));
}

const manifests = new Map();
for (const [dir, expectedName] of packages) {
  const json = manifest(dir);
  if (json.name !== expectedName) throw new Error(`${dir} name must be ${expectedName}`);
  if (json.private === true) throw new Error(`${expectedName} must not be private`);
  if (json.license !== 'MIT') throw new Error(`${expectedName} must declare the repository MIT license`);
  if (json.repository?.url !== 'git+https://github.com/B-icy/Carthagent.git' || json.repository?.directory !== dir) {
    throw new Error(`${expectedName} must declare its monorepo repository and directory for npm provenance`);
  }
  if (json.publishConfig?.access !== 'public') throw new Error(`${expectedName} must declare publishConfig.access = public`);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(json.version)) throw new Error(`${expectedName} has invalid version ${json.version}`);
  manifests.set(expectedName, { dir, json });
}

for (const { json } of manifests.values()) {
  for (const [dependency, version] of Object.entries(json.dependencies ?? {})) {
    const dependencyManifest = manifests.get(dependency);
    if (dependencyManifest && dependencyManifest.json.version !== version) {
      throw new Error(`${json.name} depends on ${dependency}@${version}, but ${dependencyManifest.dir} is ${dependencyManifest.json.version}`);
    }
  }
}

for (const { dir, json } of manifests.values()) {
  const pack = run('npm', ['pack', '--dry-run', '--json'], { cwd: new URL(`../${dir}`, import.meta.url) });
  if (pack.status !== 0) throw new Error(`npm pack failed for ${json.name}:\n${pack.stderr}`);
  const packed = JSON.parse(pack.stdout);
  if (packed.length !== 1 || packed[0].name !== json.name || packed[0].version !== json.version) {
    throw new Error(`npm pack produced the wrong package for ${json.name}`);
  }
}

for (const { dir, json } of manifests.values()) {
  const id = `${json.name}@${json.version}`;
  const existing = run('npm', ['view', id, 'version', '--json']);
  if (existing.status === 0) {
    console.log(`Skipping ${id}; already published.`);
    continue;
  }
  if (!/E404|404 Not Found/.test(existing.stderr)) {
    throw new Error(`Could not check npm registry for ${id}:\n${existing.stderr || existing.stdout}`);
  }

  const args = ['publish', '--access', 'public', '--tag', 'latest'];
  if (dryRun) args.push('--dry-run');
  else args.push('--provenance');
  const published = run('npm', args, { cwd: new URL(`../${dir}`, import.meta.url) });
  if (published.status !== 0) {
    process.stderr.write(published.stderr);
    throw new Error(`npm publish failed for ${id}`);
  }
  if (published.stdout) process.stdout.write(published.stdout);
  if (published.stderr) process.stderr.write(published.stderr);
  console.log(`${dryRun ? 'Verified' : 'Published'} ${id}`);
}
