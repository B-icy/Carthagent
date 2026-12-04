import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const workflowsDir = new URL('../.github/workflows/', import.meta.url);

test('workflows pin every external action to a full commit SHA', async () => {
  const unpinned = [];
  for (const name of (await readdir(workflowsDir)).filter(file => /\.ya?ml$/.test(file))) {
    const lines = (await readFile(new URL(name, workflowsDir), 'utf8')).split(/\r?\n/);
    lines.forEach((line, index) => {
      const ref = line.match(/^\s*(?:-\s+)?uses:\s*['"]?([^'"\s#]+)/)?.[1];
      if (!ref || ref.startsWith('./') || ref.startsWith('docker://')) return;
      if (!/@[0-9a-f]{40}$/.test(ref)) unpinned.push(`${name}:${index + 1} ${ref}`);
    });
  }
  assert.deepEqual(unpinned, []);
});
