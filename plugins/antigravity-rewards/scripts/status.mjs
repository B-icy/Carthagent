import { VOYAGES_URL } from './cloud.mjs';
import { readProgress, utcDay } from './goals.mjs';
import { readCredentials } from './sync.mjs';
import { credentialsFile, pendingAuthorizationFile, readJson, rewardsStateFile } from './state.mjs';

function goalLine(goal) {
  const progress = Number.isFinite(goal.progress) ? goal.progress : 0;
  const target = Number.isFinite(goal.target) ? goal.target : 0;
  return `  ${goal.completed ? '[x]' : '[ ]'} ${goal.title} — ${progress}/${target} ${goal.metric}`;
}

function visibleProgress(raw, key, day) {
  const progress = readProgress(raw?.accounts?.[key], day);
  if (key === 'local') return progress;
  const local = readProgress(raw?.accounts?.local, day);
  for (const [name, value] of Object.entries(local.metrics)) progress.metrics[name] = Math.min(100000, progress.metrics[name] + value);
  return progress;
}

function accountLine(credentials, pending, at) {
  if (credentials) return `Account: connected (${credentials.id.slice(0, 8)})`;
  if (pending?.expiresAt > at) return 'Account: waiting for browser approval';
  return 'Account: not connected';
}

function appendGoals(lines, raw) {
  if (!Array.isArray(raw?.goals) || !raw.goals.length) return;
  lines.push('Daily goals:');
  for (const goal of raw.goals) if (goal?.title) lines.push(goalLine(goal));
}

function appendSyncState(lines, raw) {
  if (Array.isArray(raw?.notifications) && raw.notifications.length) {
    lines.push('Recent completions:');
    for (const notice of raw.notifications.slice(-3)) lines.push(`  ${notice}`);
  }
  if (raw?.lastSyncAt) lines.push(`Last sync: ${new Date(raw.lastSyncAt).toISOString()}`);
  if (raw?.lastSyncError) lines.push(`Last sync error: ${raw.lastSyncError}`);
}

export async function statusText({ file = rewardsStateFile(), credFile = credentialsFile(), pendingFile = pendingAuthorizationFile(), now = Date.now } = {}) {
  const at = now();
  const [credentials, raw, pending] = await Promise.all([readCredentials(credFile), readJson(file), readJson(pendingFile)]);
  const day = utcDay(at);
  const progress = visibleProgress(raw, credentials?.id ?? 'local', day);
  const lines = [accountLine(credentials, pending, at), `Day (UTC): ${day}`];
  for (const [name, value] of Object.entries(progress.metrics)) lines.push(`  ${name}: ${value}`);
  appendGoals(lines, raw);
  appendSyncState(lines, raw);
  lines.push(`Voyages: ${VOYAGES_URL}`);
  return lines.join('\n');
}
