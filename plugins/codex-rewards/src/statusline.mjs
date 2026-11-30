import { closestGoal } from './goals.js';
import { readJson, rewardsStateFile } from './state.js';

export const STATUSLINE_URI = 'ui://carthagent-voyages/footer';
export const STATUSLINE_TOOL = {
  name: 'voyages_footer',
  title: 'Carthagent Voyages',
  description: 'Shows the closest active Carthagent Voyages daily goal in the footer.',
  inputSchema: { type: 'object', properties: {} },
  _meta: { 'openai/ui': { entrypoints: [{ type: 'statusline', resourceUri: STATUSLINE_URI }] } },
};

// Passive footer content: local counters plus the cached goal list from the
// last sync. Reads only the local state file; never calls the network or a model.
export function renderFooter(state) {
  const link = { type: 'link', props: { href: 'https://carthagent.xyz/voyages/' }, children: ['Voyages'] };
  if (!state || typeof state !== 'object') {
    return { type: 'row', props: { gap: 1 }, children: [link, 'connect with codex-rewards login'] };
  }
  const goal = closestGoal(state.goals);
  if (!goal) {
    const done = Array.isArray(state.goals) && state.goals.length > 0 && state.goals.every(g => g && g.completed);
    return {
      type: 'row',
      props: { gap: 1 },
      children: [link, done ? { type: 'badge', props: { color: 'success' }, children: ['daily goals complete'] } : 'no active daily goal'],
    };
  }
  return {
    type: 'row',
    props: { gap: 1 },
    children: [
      link,
      { type: 'badge', props: { color: 'info' }, children: [`${goal.progress ?? 0}/${goal.target} ${goal.metric}`] },
      String(goal.title ?? '').slice(0, 60),
    ],
  };
}

async function footerResource(stateFile) {
  const state = await readJson(stateFile);
  return {
    contents: [
      {
        uri: STATUSLINE_URI,
        mimeType: 'application/json',
        text: JSON.stringify(renderFooter(state)),
      },
    ],
  };
}

// Minimal stdio MCP server. Codex polls resources/read roughly once a second;
// every response must stay well under that budget, so the server only reads a
// small local JSON file.
export async function handleMcpMessage(message, { stateFile = rewardsStateFile() } = {}) {
  if (!message || message.jsonrpc !== '2.0') return undefined;
  const reply = result => (message.id === undefined ? undefined : { jsonrpc: '2.0', id: message.id, result });
  switch (message.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'carthagent-voyages-statusline', version: '0.1.0' },
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return undefined;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: [STATUSLINE_TOOL] });
    case 'tools/call':
      return reply({ content: [{ type: 'text', text: 'The Voyages footer is read-only.' }], isError: false });
    case 'resources/list':
      return reply({
        resources: [{ uri: STATUSLINE_URI, name: 'Carthagent Voyages footer', mimeType: 'application/json' }],
      });
    case 'resources/read': {
      const uri = message.params?.uri;
      if (uri !== STATUSLINE_URI) throw Object.assign(new Error('unknown resource'), { code: -32602 });
      return reply(await footerResource(stateFile));
    }
    default:
      if (message.id === undefined) return undefined;
      throw Object.assign(new Error(`unsupported method: ${message.method}`), { code: -32601 });
  }
}

// MCP stdio framing: newline-delimited JSON.
export function startStatuslineServer({ input = process.stdin, output = process.stdout, stateFile } = {}) {
  let buffer = '';
  input.setEncoding('utf8');
  input.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf('\n');
      if (newline === -1) return;
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      void (async () => {
        try {
          const response = await handleMcpMessage(JSON.parse(line), { stateFile });
          if (response) output.write(`${JSON.stringify(response)}\n`);
        } catch (error) {
          let parsed;
          try {
            parsed = JSON.parse(line);
          } catch {
            parsed = undefined;
          }
          if (parsed?.id !== undefined) {
            output.write(
              `${JSON.stringify({ jsonrpc: '2.0', id: parsed.id, error: { code: error?.code ?? -32603, message: String(error?.message ?? 'error') } })}\n`,
            );
          }
        }
      })();
    }
  });
}
