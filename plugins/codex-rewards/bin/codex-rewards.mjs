#!/usr/bin/env node
import { cloudUrl, pollDeviceToken, requestDeviceAuthorization, tokenBundle, VOYAGES_SCOPES } from '../src/cloud.js';
import { cliCommand, hookCommand, installHooks, uninstallHooks, userHooksFile } from '../src/install.mjs';
import { runHook } from '../src/hook.mjs';
import { readProgress, utcDay } from '../src/goals.js';
import { startStatuslineServer } from '../src/statusline.mjs';
import { readCredentials, recordSyncError, syncProgress, writeCredentials } from '../src/sync.mjs';
import { credentialsFile, readJson, rewardsDataDir, rewardsStateFile } from '../src/state.js';
import { rm } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CLI_PATH = fileURLToPath(import.meta.url);

function baseUrlFrom(argv) {
  const flag = argv.indexOf('--api-url');
  return cloudUrl(flag !== -1 ? argv[flag + 1] : undefined);
}

// Hook-spawned syncs run without --api-url or CARTHAGENT_CLOUD_URL; they must
// use the API the credential was issued by, never fall back to the default.
function explicitBaseUrl(argv, env = process.env) {
  const flag = argv.indexOf('--api-url');
  const value = flag !== -1 ? argv[flag + 1] : env.CARTHAGENT_CLOUD_URL;
  return typeof value === 'string' && value.trim() ? cloudUrl(value) : undefined;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function readStdin(stream = process.stdin) {
  let data = '';
  stream.setEncoding('utf8');
  for await (const chunk of stream) data += chunk;
  return data;
}

async function login(argv) {
  const baseUrl = baseUrlFrom(argv);
  const authorization = await requestDeviceAuthorization(baseUrl);
  const url = authorization.verificationUriComplete || authorization.verificationUri;
  console.log('Connect Carthagent Voyages');
  console.log('');
  console.log(`Open: ${url}`);
  if (!authorization.verificationUriComplete && authorization.userCode) console.log(`Code: ${authorization.userCode}`);
  console.log('');
  console.log('Check that the access shown in your browser is Voyages read/write, approve, then return here.');
  const expiresIn = Math.max(1, Number(authorization.expiresIn) || 600);
  const interval = Math.max(1000, Number(authorization.interval || 5) * 1000);
  const deadline = Date.now() + expiresIn * 1000;
  while (Date.now() < deadline) {
    await sleep(interval);
    const tokens = await pollDeviceToken(baseUrl, authorization.deviceCode);
    if (!tokens) continue;
    // Fresh credential id per login: the device flow carries no account
    // identity, so reusing an id could transfer one account's local totals to
    // a different account. Under-counting a rare same-day re-login is safer
    // than inflating a different account.
    const credentials = await writeCredentials(credentialsFile(), {
      ...tokenBundle(tokens),
      baseUrl,
      scopes: [...VOYAGES_SCOPES],
      clientName: authorization.clientName,
    });
    console.log(`Connected. Counters sync passively while you use Codex. View progress at https://carthagent.xyz/voyages/`);
    return credentials;
  }
  console.error('The device code expired before approval. Run codex-rewards login again.');
  process.exitCode = 1;
}

async function logout() {
  await rm(credentialsFile(), { force: true });
  console.log('Signed out. Local counters are kept; delete them with: rm -rf ' + rewardsDataDir());
}

async function status(argv) {
  const file = rewardsStateFile();
  const credentials = await readCredentials();
  const raw = await readJson(file);
  const day = utcDay();
  const key = credentials?.id ?? 'local';
  const progress = readProgress(raw?.accounts?.[key], day);
  console.log(`Account: ${credentials ? `connected (${credentials.id.slice(0, 8)})` : 'not connected — run codex-rewards login'}`);
  console.log(`Day (UTC): ${day}`);
  for (const [name, value] of Object.entries(progress.metrics)) console.log(`  ${name}: ${value}`);
  if (raw?.lastSyncAt) console.log(`Last sync: ${new Date(raw.lastSyncAt).toISOString()}`);
  if (raw?.lastSyncError) console.log(`Last sync error: ${raw.lastSyncError}`);
  printGoals(raw?.goals);
  console.log('Voyages: https://carthagent.xyz/voyages/');
}

function printGoals(goals) {
  if (!Array.isArray(goals) || !goals.length) return;
  console.log('Daily goals:');
  for (const goal of goals) {
    console.log(`  ${goal.completed ? '[x]' : '[ ]'} ${goal.title} — ${goal.progress}/${goal.target} ${goal.metric}`);
  }
}

async function sync(argv) {
  const baseUrl = explicitBaseUrl(argv);
  const file = rewardsStateFile();
  try {
    let result = await syncProgress({ baseUrl, file, force: argv.includes('--force') });
    if (result.reason === 'sync_in_progress') {
      // A skipped flush must not lose the newest counters: wait out the
      // in-flight sync and try once more, since totals only grow and the
      // server keeps the per-day maximum.
      await sleep(6000);
      result = await syncProgress({ baseUrl, file, force: argv.includes('--force') });
    }
    if (!process.env.CARTHAGENT_REWARDS_QUIET) {
      if (result.reason === 'signed_out') console.log('Not connected. Run codex-rewards login.');
      else console.log(result.synced ? 'Progress synced.' : `Nothing to sync${result.reason ? ` (${result.reason})` : ''}.`);
    }
  } catch (error) {
    await recordSyncError(file, error);
    if (!process.env.CARTHAGENT_REWARDS_QUIET) console.error(`Sync failed: ${error?.code || error?.message || 'unknown error'}`);
    process.exitCode = 1;
  }
}

async function install() {
  const command = hookCommand({ cliPath: CLI_PATH });
  const hooksFile = userHooksFile();
  await installHooks({ hooksFile, command });
  console.log(`Registered Carthagent Voyages hooks in ${hooksFile}`);
  console.log('');
  console.log('Next steps:');
  console.log('  1. Run: codex-rewards login');
  console.log('  2. Start Codex and open /hooks to review and trust the new hooks.');
  console.log('  3. Optional footer: codex mcp add carthagent-voyages -- ' + cliCommand({ cliPath: CLI_PATH, args: ['statusline'] }));
  console.log('     then enable Custom status line in /experimental, restart the TUI, and pick it in /statusline.');
}

async function hook() {
  const input = await readStdin();
  hookDebug('received', undefined, input.slice(0, 120));
  try {
    const output = await runHook(input, { debug: hookDebug });
    hookDebug('processed', undefined, '');
    if (output) process.stdout.write(`${output}\n`);
  } catch (error) {
    hookDebug('fatal', error);
  }
}

function hookDebug(stage, error, extra) {
  const file = process.env.CARTHAGENT_REWARDS_DEBUG;
  if (!file) return;
  const line = `${new Date().toISOString()} ${stage} ${extra ?? ''} ${error ? String(error?.stack || error).slice(0, 500) : ''}\n`;
  try {
    appendFileSync(file, line, { mode: 0o600 });
  } catch {}
}

const commands = { install, uninstall: uninstallCommand, login, logout, status, sync, hook, statusline: startStatuslineServerCommand };

async function uninstallCommand() {
  const removed = await uninstallHooks({});
  console.log(removed ? 'Removed Carthagent Voyages hooks from the Codex user hooks file.' : 'No Codex hooks file found.');
}

function startStatuslineServerCommand() {
  startStatuslineServer({});
}

const command = process.argv[2];
if (!commands[command]) {
  console.log('Carthagent Voyages rewards for Codex');
  console.log('');
  console.log('Usage: codex-rewards <command>');
  console.log('');
  console.log('  install     Register lifecycle hooks in ~/.codex/hooks.json');
  console.log('  uninstall   Remove the hooks');
  console.log('  login       Connect Carthagent Voyages with a device code');
  console.log('  logout      Remove the stored Voyages credential');
  console.log('  status      Show local counters and daily goals');
  console.log('  sync        Sync counters now');
  console.log('  hook        Lifecycle hook entry point (used by Codex)');
  console.log('  statusline  Run the footer status line MCP server');
  process.exitCode = command ? 1 : 0;
} else {
  try {
    await commands[command](process.argv.slice(3));
  } catch (error) {
    if (command === 'hook') process.exit(0);
    console.error(`codex-rewards ${command} failed: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}
