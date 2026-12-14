import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function temporaryDirectory(t, prefix = 'ctg-rewards-test-') {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

export function assertProgressRollover({ addProgress, readProgress, utcDay }) {
  const day = utcDay(Date.UTC(2026, 0, 2));
  assert.deepEqual(readProgress(undefined, day), { day, metrics: { lines: 0, tests: 0, reviews: 0, commits: 0, tasks: 0, verified: 0, signins: 0 } });
  const state = addProgress({ day, metrics: { lines: 2, tests: 0 } }, { lines: 3, unknown: 99, tests: -1 }, day);
  assert.equal(state.metrics.lines, 5);
  assert.equal(state.metrics.tests, 0);
  const next = addProgress(state, { lines: 1 }, '2026-01-03');
  assert.equal(next.day, '2026-01-03');
  assert.equal(next.metrics.lines, 1);
}

export function assertCloudUrlSecurity(cloudUrl) {
  assert.equal(cloudUrl({}, {}), 'https://api.carthagent.xyz');
  assert.equal(cloudUrl({ apiUrl: 'http://127.0.0.1:8787' }, {}), 'http://127.0.0.1:8787');
  assert.throws(() => cloudUrl({ apiUrl: 'http://cloud.example' }, {}), /insecure_cloud_url/);
}

export function eventQueue() {
  const events = [];
  let wake;
  return {
    push(event) {
      events.push(event);
      wake?.();
    },
    async *subscribe({ signal }) {
      let index = 0;
      while (!signal.aborted) {
        if (index < events.length) {
          yield events[index++];
          continue;
        }
        await new Promise(resolve => {
          wake = resolve;
          signal.addEventListener('abort', resolve, { once: true });
        });
      }
    },
  };
}
