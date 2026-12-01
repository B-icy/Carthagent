import { readProgress, utcDay } from './goals.js';
import { credentialsFile, readJson, rewardsStateFile, withFileLock, writeJson } from './state.js';
import { readCredentials } from './sync.mjs';

const SESSION_PRUNE_MS = 2 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 200;

async function accountKey(credFile) {
  const credentials = await readCredentials(credFile);
  return credentials?.id ?? 'local';
}

// Apply daily-goal increments to the per-account, per-UTC-day buckets. All
// writes go through the mkdir-lock + atomic rename in state.js because several
// hook processes can run concurrently for one session.
export async function applyIncrements(
  increments,
  { file = rewardsStateFile(), credFile = credentialsFile(), now = Date.now(), sessionID, markChanged = false } = {},
) {
  if (!Object.values(increments).some(value => value > 0)) return;
  const key = await accountKey(credFile);
  await withFileLock(file, async () => {
    const raw = (await readJson(file)) ?? {};
    const day = utcDay(now());
    const accounts = raw.accounts && typeof raw.accounts === 'object' ? { ...raw.accounts } : {};
    accounts[key] = { day, metrics: mergeIncrements(readProgress(accounts[key], day).metrics, increments) };
    const next = { ...raw, accounts };
    if (markChanged && sessionID && (increments.lines ?? 0) > 0) {
      next.sessions = markSessionChanged(raw.sessions, sessionID, now());
    }
    await writeJson(file, next);
  });
}

function mergeIncrements(base, increments) {
  const metrics = { ...base };
  for (const [name, value] of Object.entries(increments)) {
    if (!(name in metrics) || !Number.isSafeInteger(value) || value <= 0) continue;
    metrics[name] = Math.min(100000, metrics[name] + value);
  }
  return metrics;
}

function markSessionChanged(existing, sessionID, at) {
  const sessions = existing && typeof existing === 'object' ? { ...existing } : {};
  sessions[sessionID] = { changed: true, at };
  for (const [id, info] of Object.entries(sessions)) {
    if (!info || typeof info !== 'object' || at - (info.at ?? 0) > SESSION_PRUNE_MS) delete sessions[id];
  }
  const ids = Object.keys(sessions);
  if (ids.length > MAX_SESSIONS) {
    ids.sort((a, b) => (sessions[a].at ?? 0) - (sessions[b].at ?? 0));
    for (const id of ids.slice(0, ids.length - MAX_SESSIONS)) delete sessions[id];
  }
  return sessions;
}
