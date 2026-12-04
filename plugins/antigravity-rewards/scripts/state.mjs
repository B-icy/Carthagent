import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 5_000;

function usable(value) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function rewardsDataDir(env = process.env, platform = process.platform, home = homedir()) {
  const override = usable(env.CARTHAGENT_ANTIGRAVITY_REWARDS_HOME);
  if (override) return override;
  const root =
    platform === 'win32' ? (usable(env.LOCALAPPDATA) ?? join(home, 'AppData', 'Local')) : (usable(env.XDG_STATE_HOME) ?? join(home, '.local', 'state'));
  return join(root, 'carthagent', 'antigravity-rewards');
}

function dataFile(env, variable, name) {
  return usable(env[variable]) ?? join(rewardsDataDir(env), name);
}

export function rewardsStateFile(env = process.env) {
  return dataFile(env, 'CARTHAGENT_ANTIGRAVITY_REWARDS_STATE', 'state.json');
}

export function credentialsFile(env = process.env) {
  return dataFile(env, 'CARTHAGENT_ANTIGRAVITY_REWARDS_CREDENTIALS', 'credentials.json');
}

export function pendingAuthorizationFile(env = process.env) {
  return dataFile(env, 'CARTHAGENT_ANTIGRAVITY_REWARDS_PENDING', 'pending-authorization.json');
}

export function readJson(file, fallback = undefined) {
  return readFile(file, 'utf8')
    .then(content => JSON.parse(content))
    .catch(() => fallback);
}

function temporaryName(directory) {
  return join(directory, `.atomic-${process.pid}-${crypto.randomUUID()}.tmp`);
}

async function removeQuietly(file) {
  await rm(file, { force: true }).catch(() => {});
}

export async function writeJson(file, value) {
  const directory = dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = temporaryName(directory);
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await removeQuietly(temporary);
  }
}

async function removeExpiredLock(lockPath, now) {
  try {
    const info = await stat(lockPath);
    if (now() - info.mtimeMs >= LOCK_STALE_MS) await rm(lockPath, { force: true });
  } catch {
    /* The lock can disappear or be replaced while processes race. */
  }
}

async function acquire(lockPath, now) {
  const expires = now() + LOCK_TIMEOUT_MS;
  for (;;) {
    let handle;
    try {
      handle = await open(lockPath, 'wx', 0o600);
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      await removeExpiredLock(lockPath, now);
      if (now() > expires) throw new Error('state_lock_timeout');
      await new Promise(resolve => setTimeout(resolve, 20));
      continue;
    }
    return handle;
  }
}

async function releaseLock(handle, lockPath) {
  await handle.close().catch(() => {});
  await removeQuietly(lockPath);
}

export function withFileLock(file, work, now = Date.now) {
  const lockPath = `${file}.lock`;
  return mkdir(dirname(file), { recursive: true, mode: 0o700 })
    .then(() => acquire(lockPath, now))
    .then(async handle => {
      try {
        return await work();
      } finally {
        await releaseLock(handle, lockPath);
      }
    });
}
