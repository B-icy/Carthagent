#!/usr/bin/env node
import { rm } from 'node:fs/promises';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { authorizationInstructions, beginDeviceAuthorization } from './auth.mjs';
import { cloudUrl, VOYAGES_URL } from './cloud.mjs';
import { statusText } from './status.mjs';
import { credentialsFile, pendingAuthorizationFile } from './state.mjs';
import { syncProgress } from './sync.mjs';

export const MCP_TOOLS = [
  {
    name: 'connect',
    title: 'Connect Voyages',
    description: 'Start Carthagent Voyages browser device authorization.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'status',
    title: 'Voyages status',
    description: 'Show local counters, cached daily goals, sync state, and connection state.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sync',
    title: 'Sync Voyages',
    description: 'Flush aggregate local Voyages counters to Carthagent Cloud.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'disconnect',
    title: 'Disconnect Voyages',
    description: 'Remove the stored Carthagent Voyages device credential.',
    inputSchema: { type: 'object', properties: {} },
  },
];

const textResult = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });

async function callTool(name, options) {
  if (name === 'connect') {
    const pending = await beginDeviceAuthorization({ ...options, baseUrl: options.baseUrl ?? cloudUrl() });
    return textResult(authorizationInstructions(pending));
  }
  if (name === 'status') return textResult(await statusText(options));
  if (name === 'sync') {
    const result = await syncProgress(options);
    if (result.reason === 'signed_out') return textResult('Not connected. Connect Carthagent Voyages first.');
    return textResult(result.synced ? `Progress synced. View Voyages at ${VOYAGES_URL}` : `Nothing to sync${result.reason ? ` (${result.reason})` : ''}.`);
  }
  if (name === 'disconnect') {
    await rm(options.credFile ?? credentialsFile(), { force: true });
    await rm(options.pendingFile ?? pendingAuthorizationFile(), { force: true });
    return textResult('Signed out. Local counters are kept on this machine.');
  }
  throw Object.assign(new Error(`unknown tool: ${name}`), { code: -32602 });
}

async function rpcResult(message, options) {
  if (message.method === 'initialize') {
    return {
      protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'carthagent-voyages', version: '0.1.0' },
    };
  }
  if (message.method === 'ping') return {};
  if (message.method === 'tools/list') return { tools: MCP_TOOLS };
  if (message.method === 'tools/call') return callTool(message.params?.name, options);
  throw Object.assign(new Error(`unsupported method: ${message.method}`), { code: -32601 });
}

export async function handleMcpMessage(message, options = {}) {
  if (!message || message.jsonrpc !== '2.0') return undefined;
  if (message.id === undefined) return undefined;
  if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return undefined;
  return { jsonrpc: '2.0', id: message.id, result: await rpcResult(message, options) };
}

function writeError(output, parsed, error) {
  if (parsed?.id === undefined) return;
  const body = { code: error?.code ?? -32603, message: String(error?.message ?? 'error') };
  output.write(`${JSON.stringify({ jsonrpc: '2.0', id: parsed.id, error: body })}\n`);
}

// MCP stdio framing: newline-delimited JSON.
export function startMcpServer({ input = process.stdin, output = process.stdout, options = {} } = {}) {
  const lines = readline.createInterface({ input, terminal: false });
  lines.on('line', line => {
    void (async () => {
      let parsed;
      try {
        if (!line.trim()) return;
        parsed = JSON.parse(line);
        const response = await handleMcpMessage(parsed, options);
        if (response) output.write(`${JSON.stringify(response)}\n`);
      } catch (error) {
        writeError(output, parsed, error);
      }
    })();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startMcpServer();
