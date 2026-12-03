import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pollDeviceToken, requestDeviceAuthorization, tokenBundle, VOYAGES_SCOPES } from './cloud.mjs';
import { writeCredentials } from './sync.mjs';
import { credentialsFile, pendingAuthorizationFile, readJson, writeJson } from './state.mjs';

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function authorizationInstructions(pending) {
  const url = pending.verificationUriComplete || pending.verificationUri;
  const lines = [`Open ${url} to connect Carthagent Voyages.`];
  if (!pending.verificationUriComplete && pending.userCode) lines.push(`Code: ${pending.userCode}`);
  lines.push('Check that the access shown in your browser is Voyages read/write, approve it, then ask for Voyages status.');
  return lines.join('\n');
}

export async function beginDeviceAuthorization({
  baseUrl,
  pendingFile = pendingAuthorizationFile(),
  fetchImpl = globalThis.fetch,
  cliPath = fileURLToPath(new URL('./carthagent-voyages.mjs', import.meta.url)),
  execPath = process.execPath,
  spawnPoller = true,
} = {}) {
  const authorization = await requestDeviceAuthorization(baseUrl, { fetchImpl });
  const expiresIn = Math.max(1, Number(authorization.expiresIn) || 600);
  const pending = {
    deviceCode: authorization.deviceCode,
    userCode: authorization.userCode,
    verificationUri: authorization.verificationUri,
    verificationUriComplete: authorization.verificationUriComplete,
    interval: Math.max(1, Number(authorization.interval) || 5),
    expiresAt: Date.now() + expiresIn * 1000,
    baseUrl,
    clientName: authorization.clientName,
  };
  await writeJson(pendingFile, pending);
  if (spawnPoller) {
    try {
      const child = spawn(execPath, [cliPath, 'poll-device'], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch {
      /* The next manual poll-device run can finish the authorization. */
    }
  }
  return pending;
}

export async function finishDeviceAuthorization({
  pendingFile = pendingAuthorizationFile(),
  credFile = credentialsFile(),
  fetchImpl = globalThis.fetch,
  now = Date.now,
  sleepImpl = defaultSleep,
} = {}) {
  const pending = await readJson(pendingFile);
  if (!pending || typeof pending.deviceCode !== 'string' || typeof pending.baseUrl !== 'string') return undefined;
  while (now() < pending.expiresAt) {
    const tokens = await pollDeviceToken(pending.baseUrl, pending.deviceCode, { fetchImpl, signal: AbortSignal.timeout(10_000) });
    if (tokens) {
      const current = await readJson(pendingFile);
      if (current?.deviceCode !== pending.deviceCode) return undefined;
      const credentials = await writeCredentials(credFile, {
        ...tokenBundle(tokens, now()),
        baseUrl: pending.baseUrl,
        scopes: [...VOYAGES_SCOPES],
        clientName: pending.clientName,
      });
      await rm(pendingFile, { force: true });
      return credentials;
    }
    await sleepImpl(Math.max(1000, Number(pending.interval) || 5) * 1000);
  }
  await rm(pendingFile, { force: true });
  return undefined;
}
