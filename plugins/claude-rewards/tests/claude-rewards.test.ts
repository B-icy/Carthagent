import { expect, test } from 'claude-code/testing';

function stubRuntime(on, saved, statuses) {
  const versions = new Map();
  on('store.get', ($, e) => {
    const value = saved.get(e.key);
    return e.isVersioned ? { value, version: versions.get(e.key) ?? 0 } : { value };
  });
  on('store.set', ($, e) => {
    const current = versions.get(e.key) ?? 0;
    if (e.options?.ifVersion !== undefined && e.options.ifVersion !== current) return { value: { isSet: false, version: current } };
    const version = current + 1;
    saved.set(e.key, structuredClone(e.value));
    versions.set(e.key, version);
    return { value: { isSet: true, version } };
  });
  on('session.start', () => ({ cwd: '/work' }));
  on('command.register', () => ({ value: undefined }));
  on('session.id', () => ({ value: 'session-one' }));
  on('ui.status', ($, e) => {
    statuses.push(e.text);
    return { value: undefined };
  });
  on('ui.log', ($, e) => {
    return { value: undefined };
  });
  on('ui.toast', () => ({ value: undefined }));
  on('fs.read', ($, e) => ({ value: e.path.endsWith('note.txt') ? 'old\n' : '' }));
  on('env.get', () => ({ value: undefined }));
  on('session.waitUntil', () => ({ value: undefined }));
  on('clock.after', () => ({ value: { cancel: () => {} } }));
  on('turn.complete', () => ({ text: '' }));
}

test('passively counts writes, failing tests, commits, and a completed changed turn', async ($, on) => {
  const saved = new Map();
  const statuses = [];
  stubRuntime(on, saved, statuses);
  on('tool.call', ($, e) => ({ result: {}, isError: e.command === 'npm test' }));

  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: 'Write', file_path: '/work/note.txt', content: 'old\nnew\n' });
  await $.tool.call({ tool: 'Bash', command: 'npm test' });
  await $.tool.call({ tool: 'Bash', command: 'git commit -m change' });
  await $.turn.complete({ turnId: 'turn-one', reason: 'answer', answer: 'done', durationMs: 1, isAborted: false, usage: null });

  const state = saved.get('v1');
  expect(state.unassigned.metrics.lines).toBe(1);
  expect(state.unassigned.metrics.tests).toBe(1);
  expect(state.unassigned.metrics.commits).toBe(1);
  expect(state.unassigned.metrics.tasks).toBe(1);
  expect(state.unassigned.metrics.reviews).toBe(0);
  expect(state.unassigned.metrics.verified).toBe(0);
  expect(statuses).toContain('Voyages: connect · carthagent.xyz/voyages/');
});

test('command output is display-only and never prompts a model', async ($, on) => {
  const saved = new Map();
  const statuses = [];
  stubRuntime(on, saved, statuses);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const answer = await $.command.run({ command: 'carthagent-voyages', args: 'status' });
  expect(answer.isTextDisplayOnly).toBe(true);
  expect(answer.text).toContain('https://carthagent.xyz/voyages/');
});
