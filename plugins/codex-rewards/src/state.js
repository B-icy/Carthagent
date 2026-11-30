import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 5_000;

export function rewardsDataDir(env = process.env, platform = process.platform, home = homedir()) {
  if (typeof env.CARTHAGENT_REWARDS_HOME === 'string' && env.CARTHAGENT_REWARDS_HOME.trim()) return env.CARTHAGENT_REWARDS_HOME;
  if (platform === 'win32') {
    const base = typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim() ? env.LOCALAPPDATA : join(home, 'AppData', 'Local');
    return join(base, 'carthagent', 'codex-rewards');
  }
  const stateHome = typeof env.XDG_STATE_HOME === 'string' && env.XDG_STATE_HOME.trim() ? env.XDG_STATE_HOME : join(home, '.local', 'state');
  return join(stateHome, 'carthagent', 'codex-rewards');
}

export function rewardsStateFile(env = process.env) {
  if (typeof env.CARTHAGENT_REWARDS_STATE === 'string' && env.CARTHAGENT_REWARDS_STATE.trim()) return env.CARTHAGENT_REWARDS_STATE;
  return join(rewardsDataDir(env), 'state.json');
}

export function credentialsFile(env = process.env) {
  if (typeof env.CARTHAGENT_REWARDS_CREDENTIALS === 'string' && env.CARTHAGENT_REWARDS_CREDENTIALS.trim()) return env.CARTHAGENT_REWARDS_CREDENTIALS;
  return join(rewardsDataDir(env), 'credentials.json');
}

export async function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, file);
}

async function removeStaleLock(lockPath, now) {
  try {
    const info = await stat(lockPath);
    if (now() - info.mtimeMs >= LOCK_STALE_MS) await rm(lockPath, { recursive: true, force: true });
  } catch {
    /* Another process may already have removed it. */
  }
}

async function acquireLock(lockPath, now = Date.now) {
  const started = now();
  for (;;) {
    try {
      await mkdir(lockPath);
      return;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      await removeStaleLock(lockPath, now);
      if (now() - started > LOCK_TIMEOUT_MS) throw new Error('state_lock_timeout');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
}

export async function withFileLock(file, work, now = Date.now) {
  const lockPath = `${file}.lock`;
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await acquireLock(lockPath, now);
  try {
    return await work();
  } finally {
    await rm(lockPath, { recursive: true, force: true }).catch(() => {});
  }
}
