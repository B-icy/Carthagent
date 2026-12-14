import { cloudRequest, cloudUrl, credentialFromTokens, credentialKey, timeoutSignal, VOYAGES_URL } from '../src/cloud.js';
import { completeSessionTask, markSessionChanged, readState, recordProgress, statusText, syncAccount } from '../src/core.js';
import { editToolProgress, isCommitCommand, isEditTool, isPatchTool, isTestCommand, isWriteTool, patchChangedLines, writeToolProgress } from '../src/goals.js';

const COMMAND = 'carthagent-voyages';
const CLIENT_NAME = 'Claude Code rewards';
const DISCONNECTED_VALUE = 'disconnected';
const MIDTURN_SYNC_THROTTLE_MS = 30_000;

function credentialsFromOptions(options) {
  const accessToken = typeof options.access_token === 'string' && options.access_token ? options.access_token : undefined;
  const refreshToken = typeof options.refresh_token === 'string' && options.refresh_token ? options.refresh_token : undefined;
  const expiresAt = Number(options.expires_at || 0);
  if (!accessToken || !refreshToken || accessToken === DISCONNECTED_VALUE || refreshToken === DISCONNECTED_VALUE) return null;
  return { accessToken, refreshToken, expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0 };
}

function pluginIdFromRoot(root, name) {
  const normalized = String(root).replaceAll('\\', '/').replace(/\/+$/, '');
  const cache = normalized.match(/\/plugins\/cache\/([^/]+)\/([^/]+)\/[^/]+$/);
  if (cache) return `${cache[2]}@${cache[1]}`;
  if (String(name).includes('@')) return name;
  if (normalized.includes('/.claude/skills/')) return `${name}@skills-dir`;
  return `${name}@inline`;
}

function normalizePath(path) {
  return String(path ?? '')
    .replaceAll('\\', '/')
    .replace(/\/+$/, '');
}

export function selectInstalledPluginId(plugins, root, name) {
  const normalizedRoot = normalizePath(root);
  const matches = (Array.isArray(plugins) ? plugins : []).filter(plugin => {
    if (!plugin?.id || !String(plugin.id).startsWith(`${name}@`)) return false;
    return normalizePath(plugin.installPath) === normalizedRoot || normalizePath(plugin.readFromFolder) === normalizedRoot;
  });
  return matches.length === 1 ? matches[0].id : null;
}

async function resolvePluginId($) {
  const fallback = pluginIdFromRoot($.plugin.root, $.plugin.name);
  const result = await $.process.run(['claude', 'plugin', 'list', '--json'], { timeoutMs: 15_000 });
  if (result.exitCode !== 0) return fallback;
  try {
    return selectInstalledPluginId(JSON.parse(result.stdout), $.plugin.root, $.plugin.name) ?? fallback;
  } catch {
    return fallback;
  }
}

async function saveCredentials($, credential) {
  const pluginId = await resolvePluginId($);
  const disconnected = !credential;
  const values = {
    access_token: disconnected ? DISCONNECTED_VALUE : credential.accessToken,
    refresh_token: disconnected ? DISCONNECTED_VALUE : credential.refreshToken,
    expires_at: disconnected ? '0' : String(Math.round(credential.expiresAt)),
  };
  const result = await $.process.run(['claude', 'plugin', 'configure', pluginId, '--values-stdin'], {
    stdin: JSON.stringify(values),
    timeoutMs: 15_000,
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || 'credential_save_failed');
}

function createFetch($) {
  return async (url, init) => {
    const response = await $.http.fetch(url, init);
    return {
      ok: response.ok,
      status: response.status,
      text: async () => response.text,
    };
  };
}

function storePort($) {
  return {
    get: (key, options) => $.store.get(key, options),
    set: (key, value, options) => $.store.set(key, value, options),
  };
}

async function readPrevious($, input) {
  const path = input?.file_path;
  if (typeof path !== 'string' || !path) return undefined;
  try {
    return await $.fs.read(path);
  } catch {
    return undefined;
  }
}

function completionText(goals) {
  const parts = goals.map(goal => goal.title ?? goal.id).filter(Boolean);
  return parts.length ? `Voyages goal complete: ${parts.join(', ')}` : 'Voyages goal complete';
}

async function updateStatus($, runtime) {
  try {
    const state = await readState(storePort($));
    const account = runtime.credentials ? state.accounts[credentialKey(runtime.credentials.accessToken)] : undefined;
    $.ui.status(statusText(account, Boolean(runtime.credentials)));
  } catch {
    $.ui.status(undefined);
  }
}

async function syncOnce($, runtime) {
  if (!runtime.credentials) return;
  const baseUrl = cloudUrl(runtime.options, { CARTHAGENT_CLOUD_URL: await $.env.get('CARTHAGENT_CLOUD_URL') });
  const result = await syncAccount({
    store: storePort($),
    credentials: runtime.credentials,
    baseUrl,
    fetchImpl: createFetch($),
    saveCredentials: async nextCredentials => {
      await saveCredentials($, nextCredentials);
      runtime.credentials = nextCredentials;
    },
    onCompleted: async goals => {
      const text = completionText(goals);
      try {
        await $.ui.notify(`${text} · ${VOYAGES_URL}`, { title: 'Carthagent Voyages' });
      } catch {
        $.ui.toast(text);
      }
    },
  });
  if (result?.credential) runtime.credentials = result.credential;
  await updateStatus($, runtime);
}

function enqueueSync($, runtime) {
  if (!runtime.credentials) return Promise.resolve();
  const work = runtime.syncChain
    .then(() => syncOnce($, runtime))
    .catch(error => {
      try {
        $.ui.log(`Voyages sync failed: ${error.message}`, { to: 'debug' });
      } catch {}
    });
  runtime.syncChain = work;
  try {
    $.session.waitUntil(work, { label: 'Syncing Voyages progress' });
  } catch {}
  return work;
}

// Long turns otherwise delay goal notifications until turn end. The payload is
// idempotent running totals, so a mid-turn sync at this throttle only adds a
// small status POST; syncChain serializes it with any turn-end sync.
function maybeEnqueueMidturnSync($, runtime, now = Date.now()) {
  if (!runtime.credentials) return;
  if (now - (runtime.lastMidturnSyncAt ?? 0) < MIDTURN_SYNC_THROTTLE_MS) return;
  runtime.lastMidturnSyncAt = now;
  void enqueueSync($, runtime);
}

async function recordIncrements($, runtime, increments) {
  if (!increments || !Object.values(increments).some(Boolean)) return;
  const key = runtime.credentials ? credentialKey(runtime.credentials.accessToken) : undefined;
  await recordProgress(storePort($), key, increments, Date.now());
  if (increments.lines) await markSessionChanged(storePort($), runtime.sessionId, Date.now());
  await updateStatus($, runtime);
}

async function completeTaskAndSync($, runtime) {
  const key = runtime.credentials ? credentialKey(runtime.credentials.accessToken) : undefined;
  await completeSessionTask(storePort($), key, runtime.sessionId, Date.now());
  await enqueueSync($, runtime);
}

function scheduleMidnightSync($, runtime) {
  const now = Date.now();
  const midnight = Math.floor(now / 86_400_000) * 86_400_000 + 86_400_000;
  $.clock.after(midnight - now + 1_000, () => {
    enqueueSync($, runtime);
    scheduleMidnightSync($, runtime);
  });
}

async function startDeviceAuthorization($, runtime) {
  const baseUrl = cloudUrl(runtime.options, { CARTHAGENT_CLOUD_URL: await $.env.get('CARTHAGENT_CLOUD_URL') });
  return {
    baseUrl,
    authorization: await cloudRequest(baseUrl, '/v1/device/authorizations', {
      method: 'POST',
      body: { clientName: CLIENT_NAME, scopes: ['voyages:read', 'voyages:write'] },
      signal: timeoutSignal(10_000),
      fetchImpl: createFetch($),
    }),
  };
}

async function pollDeviceToken(baseUrl, authorization, $) {
  const interval = Math.max(Number(authorization.interval ?? 2), 1) * 1000;
  const deadline = Date.now() + Number(authorization.expiresIn ?? 900) * 1000;
  while (Date.now() < deadline) {
    await $.clock.sleep(interval);
    try {
      return await cloudRequest(baseUrl, '/v1/device/token', {
        method: 'POST',
        body: { deviceCode: authorization.deviceCode },
        signal: timeoutSignal(10_000),
        fetchImpl: createFetch($),
      });
    } catch (error) {
      if (error.status !== 428 || error.payload?.error !== 'authorization_pending') throw error;
    }
  }
  throw new Error('device_authorization_expired');
}

async function finishDeviceAuthorization($, runtime, baseUrl, authorization) {
  try {
    const tokens = await pollDeviceToken(baseUrl, authorization, $);
    const nextCredentials = credentialFromTokens(tokens);
    await saveCredentials($, nextCredentials);
    runtime.credentials = nextCredentials;
    await updateStatus($, runtime);
    await enqueueSync($, runtime);
    try {
      await $.ui.notify(`Voyages connected · ${VOYAGES_URL}`, { title: 'Carthagent Voyages' });
    } catch {
      $.ui.toast('Voyages connected');
    }
  } catch (error) {
    $.ui.toast(`Voyages authorization failed: ${error.message}`);
  } finally {
    runtime.authRunning = false;
  }
}

// Claude Code Desktop exposes shell through its workspace MCP server as
// mcp__workspace__bash / mcp__workspace__powershell instead of the builtin
// Bash / PowerShell tools; the arguments shape is the same.
export function isShellTool(tool) {
  const normalized = String(tool ?? '').toLowerCase();
  return normalized === 'bash' || normalized === 'powershell' || normalized.endsWith('__bash') || normalized.endsWith('__powershell');
}

export function toolIncrements(e, outcome, previous) {
  const increments = {};
  if (isShellTool(e.tool) && typeof e.command === 'string') {
    const shell = String(e.tool).toLowerCase().includes('powershell') ? 'powershell' : 'bash';
    if (isTestCommand(e.command)) increments.tests = 1;
    if (!outcome?.isError && isCommitCommand(e.command, { shell })) increments.commits = 1;
  } else if (!outcome?.isError && isWriteTool(e.tool)) {
    increments.lines = writeToolProgress(e, previous);
  } else if (!outcome?.isError && isEditTool(e.tool)) {
    increments.lines = editToolProgress(e, previous);
  } else if (!outcome?.isError && isPatchTool(e.tool)) {
    increments.lines = patchChangedLines(e.patch ?? e.input ?? e.content ?? '');
  }
  return increments;
}

async function runStatusCommand($, runtime) {
  await updateStatus($, runtime);
  if (!runtime.credentials) {
    return {
      text: `Voyages is not connected. Run /${COMMAND} auth, then open ${VOYAGES_URL}`,
      isTextDisplayOnly: true,
    };
  }
  const state = await readState(storePort($));
  const account = state.accounts[credentialKey(runtime.credentials.accessToken)];
  return { text: `${statusText(account, true)}\nUse /${COMMAND} disconnect to remove the stored credential.`, isTextDisplayOnly: true };
}

async function runAuthCommand($, runtime) {
  if (runtime.authRunning) return { text: 'Voyages device authorization is already waiting for approval.', isTextDisplayOnly: true };
  runtime.authRunning = true;
  try {
    const { baseUrl, authorization } = await startDeviceAuthorization($, runtime);
    const link = authorization.verificationUriComplete ?? authorization.verificationUri;
    const work = finishDeviceAuthorization($, runtime, baseUrl, authorization);
    try {
      $.session.waitUntil(work, { label: 'Waiting for Voyages device authorization' });
    } catch {}
    return {
      text: `Open ${link} and enter code ${authorization.userCode}. Approval is checked in the background; no model request is made.`,
      isTextDisplayOnly: true,
    };
  } catch (error) {
    runtime.authRunning = false;
    return { text: `Voyages authorization could not start: ${error.message}`, isTextDisplayOnly: true };
  }
}

export function register(on, options = {}) {
  const runtime = {
    options,
    credentials: credentialsFromOptions(options),
    sessionId: undefined,
    syncChain: Promise.resolve(),
    lastMidturnSyncAt: 0,
    authRunning: false,
  };

  on('session.start', async ($, e, next) => {
    try {
      runtime.sessionId = await $.session.id();
    } catch {}
    try {
      await recordIncrements($, runtime, { signins: 1 });
    } catch {}
    await $.command.register({
      name: COMMAND,
      description: 'Connect and inspect Carthagent Voyages rewards',
    });
    const result = await next(e);
    scheduleMidnightSync($, runtime);
    await updateStatus($, runtime);
    return result;
  });

  on(
    'tool.call',
    { tool: ['Bash', 'PowerShell', 'mcp__workspace__bash', 'mcp__workspace__powershell', 'Write', 'Edit', 'MultiEdit', 'apply_patch', 'ApplyPatch', 'patch'] },
    async ($, e, next) => {
      const shouldReadBefore = isWriteTool(e.tool) || isEditTool(e.tool);
      const previous = shouldReadBefore ? await readPrevious($, e) : undefined;
      const outcome = await next(e);
      if (outcome?.deny) return outcome;

      const increments = toolIncrements(e, outcome, previous);
      if (Object.values(increments).some(Boolean)) {
        try {
          await recordIncrements($, runtime, increments);
          maybeEnqueueMidturnSync($, runtime);
        } catch (error) {
          try {
            $.ui.log(`Voyages counting failed: ${error.message}`, { to: 'debug' });
          } catch {}
        }
      }
      return outcome;
    },
  );

  on('turn.complete', async ($, e, next) => {
    const result = await next(e);
    if (!e.agentId && e.reason === 'answer') {
      try {
        await completeTaskAndSync($, runtime);
      } catch {}
    }
    return result;
  });

  on('session.end', async ($, e, next) => {
    try {
      await completeTaskAndSync($, runtime);
    } catch {}
    return next(e);
  });

  on('command.run', { command: COMMAND }, async ($, e) => {
    const action = e.args.trim().split(/\s+/)[0] || 'status';
    if (action === 'status') return runStatusCommand($, runtime);
    if (action === 'disconnect') {
      try {
        await saveCredentials($, null);
      } catch {}
      runtime.credentials = null;
      $.ui.status(statusText(undefined, false));
      return { text: 'Voyages disconnected.', isTextDisplayOnly: true };
    }
    if (action === 'auth') return runAuthCommand($, runtime);
    return { text: `Usage: /${COMMAND} [status|auth|disconnect]`, isTextDisplayOnly: true };
  });
}
