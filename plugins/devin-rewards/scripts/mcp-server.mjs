#!/usr/bin/env node
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { authorizationInstructions, beginDeviceAuthorization, cloudUrl, disconnect, statusText, syncProgress, VOYAGES_URL } from './cloud.mjs';
import { rememberPluginDataHome } from './store.mjs';

const SERVER = { name: 'carthagent-devin-rewards', version: '0.1.0' };

const tool = (name, title, description) => ({ name, title, description, inputSchema: { type: 'object', properties: {} } });

export const TOOLS = [
  tool('connect', 'Connect Voyages', 'Start browser device authorization for Carthagent Voyages.'),
  tool('status', 'Voyages status', 'Show counters, goals, sync state, and connection state.'),
  tool('sync', 'Sync Voyages', 'Flush aggregate counters to Carthagent Cloud.'),
  tool('disconnect', 'Disconnect Voyages', 'Remove the stored Voyages device credential.'),
];

const text = (value, isError = false) => ({ content: [{ type: 'text', text: value }], isError });

function pollInBackground() {
  try {
    const cli = fileURLToPath(new URL('./devin-rewards.mjs', import.meta.url));
    spawn(process.execPath, [cli, 'poll-device'], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* A later status or sync call can complete authorization. */
  }
}

async function callTool(name, options = {}) {
  if (name === 'connect') {
    const pending = await beginDeviceAuthorization({ baseUrl: options.baseUrl ?? cloudUrl(), file: options.pendingFile, fetchImpl: options.fetchImpl });
    pollInBackground();
    return text(authorizationInstructions(pending));
  }
  if (name === 'status') return text(await statusText(options));
  if (name === 'sync') {
    const result = await syncProgress(options);
    if (result.reason === 'signed_out') return text('Not connected. Connect Carthagent Voyages first.');
    return text(result.synced ? `Progress synced. View Voyages at ${VOYAGES_URL}` : `Nothing to sync${result.reason ? ` (${result.reason})` : ''}.`);
  }
  if (name === 'disconnect') {
    await disconnect(options);
    return text('Signed out. Local counters are kept on this machine.');
  }
  throw Object.assign(new Error(`unknown tool: ${name}`), { code: -32602 });
}

function initialization(message) {
  const requested = message.params?.protocolVersion;
  return {
    protocolVersion: typeof requested === 'string' ? requested : '2025-06-18',
    capabilities: { tools: {} },
    serverInfo: SERVER,
  };
}

const RPC_HANDLERS = {
  initialize: initialization,
  ping: () => ({}),
  'tools/list': () => ({ tools: TOOLS }),
  'tools/call': (message, options) => callTool(message.params?.name, options),
};

async function resultFor(message, options) {
  const handler = RPC_HANDLERS[message.method];
  if (!handler) throw Object.assign(new Error(`unsupported method: ${message.method}`), { code: -32601 });
  return handler(message, options);
}

export async function handleMcpMessage(message, options = {}) {
  if (!message || message.jsonrpc !== '2.0' || message.id === undefined) return undefined;
  if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return undefined;
  return { jsonrpc: '2.0', id: message.id, result: await resultFor(message, options) };
}

function writeFailure(output, message, error) {
  if (message?.id === undefined) return;
  const code = typeof error?.code === 'number' ? error.code : -32603;
  const failure = { code, message: String(error?.message ?? 'error') };
  output.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, error: failure })}\n`);
}

// MCP stdio framing: newline-delimited JSON.
export async function startMcpServer({ input = process.stdin, output = process.stdout, options = {} } = {}) {
  await rememberPluginDataHome().catch(() => false);
  for await (const line of readline.createInterface({ input, terminal: false })) {
    let message;
    try {
      if (!line.trim()) continue;
      message = JSON.parse(line);
      const response = await handleMcpMessage(message, options);
      if (response) output.write(`${JSON.stringify(response)}\n`);
    } catch (error) {
      writeFailure(output, message, error);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void startMcpServer();
