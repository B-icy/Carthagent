#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  authorizationInstructions,
  beginDeviceAuthorization,
  cloudUrl,
  disconnect,
  finishDeviceAuthorization,
  statusText,
  syncProgress,
  VOYAGES_URL,
} from './cloud.mjs';
import { credentialsFile, pendingFile, readJson, recordHook, rememberPluginDataHome, rewardsHome, rewardsStateFile } from './store.mjs';

const SYNC_INTERVAL_MS = 20000;

async function stdinText(stream = process.stdin) {
  let text = '';
  stream.setEncoding('utf8');
  for await (const chunk of stream) text += chunk;
  return text;
}

function argument(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

function launch(cliPath, args) {
  try {
    spawn(process.execPath, [cliPath, ...args], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch {
    return false;
  }
}

async function syncDue(file) {
  const state = await readJson(file);
  return !Number.isFinite(state?.lastSyncAt) || Date.now() - state.lastSyncAt >= SYNC_INTERVAL_MS;
}

async function connect(argv, cliPath) {
  const baseUrl = cloudUrl(argument(argv, '--api-url'));
  const pending = await beginDeviceAuthorization({ baseUrl });
  launch(cliPath, ['poll-device']);
  console.log(authorizationInstructions(pending));
}

async function sync(argv) {
  const quiet = argv.includes('--quiet');
  try {
    const result = await syncProgress({ baseUrl: argument(argv, '--api-url') });
    if (quiet) return;
    if (result.reason === 'signed_out') console.log('Not connected. Connect Carthagent Voyages first.');
    else console.log(result.synced ? `Progress synced. View Voyages at ${VOYAGES_URL}` : `Nothing to sync${result.reason ? ` (${result.reason})` : ''}.`);
  } catch (error) {
    if (!quiet) console.error(`Sync failed: ${error?.code || error?.message || 'unknown error'}`);
    process.exitCode = 1;
  }
}

async function hook(cliPath) {
  let payload;
  try {
    payload = JSON.parse(await stdinText());
    await rememberPluginDataHome().catch(() => false);
    const file = rewardsStateFile();
    const result = await recordHook(payload, { file });
    const event = payload?.hook_event_name ?? payload?.hookEventName;
    if (result.handled && (event === 'SessionStart' || event === 'Stop' || (await syncDue(file)))) launch(cliPath, ['sync', '--quiet']);
  } catch {
    /* Passive rewards never block the session. */
  }
  process.stdout.write('{}\n');
}

function usage() {
  console.log(`Usage: devin-rewards <command>

Commands:
  connect [--api-url URL]  connect Voyages with browser device approval
  status                   show local counters and cached daily goals
  sync                     flush counters now
  disconnect               remove the stored credential
  hook                     handle one Devin hook payload from stdin
  home                     print the local data directory
`);
}

export async function main(argv = process.argv.slice(2), cliPath = process.argv[1]) {
  const command = argv[0];
  switch (command) {
    case 'connect':
    case 'login':
      return connect(argv, cliPath);
    case 'poll-device': {
      const auth = await finishDeviceAuthorization();
      if (auth) console.log('Connected.');
      return undefined;
    }
    case 'status':
      console.log(await statusText());
      return undefined;
    case 'sync':
      return sync(argv);
    case 'disconnect':
    case 'logout':
      await disconnect({ credFile: credentialsFile(), pending: pendingFile() });
      console.log('Signed out. Local counters are kept on this machine.');
      return undefined;
    case 'hook':
      return hook(cliPath);
    case 'home':
      console.log(rewardsHome());
      return undefined;
    default:
      usage();
      process.exitCode = command ? 1 : 0;
      return undefined;
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch(error => {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  });
}
