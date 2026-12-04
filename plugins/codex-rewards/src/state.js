import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 5_000;

export function rewardsDataDir(env = process.env, platform = process.platform, home = homedir()) {
  const override = env.CARTHAGENT_REWARDS_HOME;
  if (typeof override === 'string' && override.trim()) return override;
  if (platform === 'win32') {
    const localAppData = typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim() ? env.LOCALAPPDATA : join(home, 'AppData', 'Local');
    return join(localAppData, 'carthagent', 'codex-rewards');
  }
  const xdg = typeof env.XDG_STATE_HOME === 'string' && env.XDG_STATE_HOME.trim() ? env.XDG_STATE_HOME : join(home, '.local', 'state');
  return join(xdg, 'carthagent', 'codex-rewards');
}

export function rewardsStateFile(env = process.env) {
  const override = env.CARTHAGENT_REWARDS_STATE;
  return typeof override === 'string' && override.trim() ? override : join(rewardsDataDir(env), 'state.json');
}

export function credentialsFile(env = process.env) {
  const override = env.CARTHAGENT_REWARDS_CREDENTIALS;
  return typeof override === 'string' && override.trim() ? override : join(rewardsDataDir(env), 'credentials.json');
}

export async function readJson(file, fallback = undefined) {
  const content = await readFile(file, 'utf8').catch(() => undefined);
  if (content === undefined) return fallback;
  try {
    return JSON.parse(content);
  } catch {
    return fallback;
  }
}

// Atomic write: serialize next to the target and rename over it, so readers
// never observe a partial file even if the process dies mid-write.
export async function writeJson(file, value) {
  const directory = dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `write-${process.pid}-${Math.random().toString(36).slice(2)}`);
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Cross-process mutex implemented as an exclusive-create lockfile. Stale
// lockfiles (holder died) are reclaimed after LOCK_STALE_MS.
async function acquire(lockPath, now) {
  const deadline = now() + LOCK_TIMEOUT_MS;
  for (;;) {
    try {
      return await open(lockPath, 'wx', 0o600);
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      try {
        const { mtimeMs } = await import('node:fs/promises').then(fs => fs.stat(lockPath));
        if (now() - mtimeMs >= LOCK_STALE_MS) await rm(lockPath, { force: true });
      } catch {
        /* The holder may have released it meanwhile. */
      }
      if (now() > deadline) throw new Error('state_lock_timeout');
      await pause(20);
    }
  }
}

export async function withFileLock(file, work, now = Date.now) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const lockPath = `${file}.lock`;
  const handle = await acquire(lockPath, now);
  try {
    return await work();
  } finally {
    await handle.close().catch(() => {});
    await rm(lockPath, { force: true }).catch(() => {});
  }
}
