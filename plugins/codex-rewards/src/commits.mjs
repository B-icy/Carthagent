import { execFile } from 'node:child_process';
import { readJson, rewardsStateFile, credentialsFile, withFileLock, writeJson } from './state.js';
import { applyIncrements } from './counters.mjs';

const COMMIT_VERIFY_WINDOW_MS = 60_000;

function latestCommitTime(dir, execFileImpl) {
  return new Promise(resolve => {
    execFileImpl('git', ['-C', dir, 'log', '-1', '--format=%ct'], { timeout: 3000 }, (error, stdout) => {
      if (error) return resolve(undefined);
      const seconds = Number(String(stdout).trim());
      resolve(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined);
    });
  });
}

// The hook payload carries no exit status, so a commit command is confirmed
// against the repository itself: the newest commit must have been created
// moments after the command ran. Reading commit timestamps is passive local
// metadata — no prompt, diff or file content is involved.
async function verifyCommitDirsImpl(dirs, eventAt, execFileImpl = execFile) {
  for (const dir of dirs) {
    const at = await latestCommitTime(dir, execFileImpl);
    if (at !== undefined && at - eventAt < COMMIT_VERIFY_WINDOW_MS && at - eventAt > -COMMIT_VERIFY_WINDOW_MS) return true;
  }
  return false;
}

const MAX_PENDING_COMMITS = 50;

// Hook processes must stay fast and can be cancelled at session end, so the
// commit is queued here and verified later by the detached sync process.
export async function queuePendingCommit(dirs, { file = rewardsStateFile(), now = Date.now } = {}) {
  if (!dirs.length) return;
  await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const pending = Array.isArray(raw.pendingCommits) ? [...raw.pendingCommits] : [];
    pending.push({ at: now(), dirs: dirs.slice(0, 4) });
    await writeJson(file, { ...raw, pendingCommits: pending.slice(-MAX_PENDING_COMMITS) });
  });
}

// Verify queued commits against their repositories and count the confirmed
// ones. Entries older than the verification window are dropped either way, so
// a failed or reverted commit never counts and every entry is processed once.
export async function sweepPendingCommits({ file = rewardsStateFile(), credFile = credentialsFile(), now = Date.now, execFileImpl = execFile } = {}) {
  const entries = await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    return Array.isArray(raw.pendingCommits) ? raw.pendingCommits.filter(entry => Number.isFinite(entry?.at) && Array.isArray(entry?.dirs)) : [];
  });
  const confirmedKeys = new Set();
  for (const entry of entries) {
    if (await verifyCommitDirsImpl(entry.dirs.slice(0, 4), entry.at, execFileImpl)) {
      confirmedKeys.add(`${entry.at}:${entry.dirs.join('|')}`);
    }
  }
  // Confirmed entries count once and drop, atomically: an overlapping sweep can
  // verify the same entry, but only the sweep that removes it from the queue
  // counts it. Unconfirmed entries stay queued until their verification window
  // expires: a sweep can race the queueing hook at session end, and git may
  // need a moment to reflect the commit.
  let counted = 0;
  await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const current = Array.isArray(raw.pendingCommits) ? raw.pendingCommits : [];
    const keep = [];
    for (const entry of current) {
      if (confirmedKeys.has(`${entry?.at}:${(entry?.dirs ?? []).join('|')}`)) {
        counted++;
        continue;
      }
      if (now() - (entry?.at ?? 0) < COMMIT_VERIFY_WINDOW_MS) keep.push(entry);
    }
    await writeJson(file, { ...raw, pendingCommits: keep });
  });
  if (counted > 0) await applyIncrements({ commits: counted }, { file, credFile, now });
  return { swept: entries.length, confirmed: counted };
}

export const verifyCommitDirs = verifyCommitDirsImpl;
