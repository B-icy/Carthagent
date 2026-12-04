#!/usr/bin/env node
import { rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { beginDeviceAuthorization, authorizationInstructions, finishDeviceAuthorization } from './auth.mjs';
import { cloudUrl, VOYAGES_URL } from './cloud.mjs';
import { runHook } from './hook.mjs';
import { statusText } from './status.mjs';
import { credentialsFile, pendingAuthorizationFile, rewardsDataDir } from './state.mjs';
import { recordSyncError, syncProgress } from './sync.mjs';

async function readStdin(stream = process.stdin) {
  let input = '';
  stream.setEncoding('utf8');
  for await (const chunk of stream) input += chunk;
  return input;
}

function optionValue(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

function explicitBaseUrl(argv, env = process.env) {
  const value = optionValue(argv, '--api-url') ?? env.CARTHAGENT_CLOUD_URL;
  return typeof value === 'string' && value.trim() ? cloudUrl(value) : undefined;
}

async function connect(argv) {
  const baseUrl = cloudUrl(optionValue(argv, '--api-url'));
  const pending = await beginDeviceAuthorization({ baseUrl, spawnPoller: false });
  console.log('Connect Carthagent Voyages');
  console.log('');
  console.log(authorizationInstructions(pending));
  const credentials = await finishDeviceAuthorization();
  if (!credentials) {
    console.error('The device code expired before approval. Run the connect command again.');
    process.exitCode = 1;
    return;
  }
  console.log(`Connected. Counters sync passively while you use Antigravity. View progress at ${VOYAGES_URL}`);
}

async function sync(argv) {
  const quiet = argv.includes('--quiet') || process.env.CARTHAGENT_ANTIGRAVITY_REWARDS_QUIET;
  try {
    let result = await syncProgress({ baseUrl: explicitBaseUrl(argv), force: argv.includes('--force') });
    if (result.reason === 'sync_in_progress') {
      await new Promise(resolve => setTimeout(resolve, 6000));
      result = await syncProgress({ baseUrl: explicitBaseUrl(argv), force: argv.includes('--force') });
    }
    if (!quiet) {
      if (result.reason === 'signed_out') console.log('Not connected. Connect Carthagent Voyages first.');
      else console.log(result.synced ? 'Progress synced.' : `Nothing to sync${result.reason ? ` (${result.reason})` : ''}.`);
    }
  } catch (error) {
    await recordSyncError(error);
    if (!quiet) console.error(`Sync failed: ${error?.code || error?.message || 'unknown error'}`);
    process.exitCode = 1;
  }
}

async function disconnect() {
  await rm(credentialsFile(), { force: true });
  await rm(pendingAuthorizationFile(), { force: true });
  console.log('Signed out. Local counters are kept; delete them with: rm -rf ' + rewardsDataDir());
}

function usage() {
  console.log(`Usage: carthagent-voyages <command>

Commands:
  connect [--api-url URL]  connect Voyages with browser device approval
  status                   show local counters and cached daily goals
  sync [--force]           flush counters now
  disconnect               remove the stored credential
  hook                     handle one Antigravity hook payload from stdin
`);
}

export async function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === 'connect' || command === 'auth' || command === 'login') return connect(argv);
  if (command === 'poll-device') {
    const credentials = await finishDeviceAuthorization();
    if (credentials) console.log('Connected.');
    return;
  }
  if (command === 'status') {
    console.log(await statusText());
    return;
  }
  if (command === 'sync') return sync(argv);
  if (command === 'disconnect' || command === 'logout') return disconnect();
  if (command === 'hook') {
    process.stdout.write(await runHook(await readStdin()));
    return;
  }
  usage();
  process.exitCode = command ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  });
}
