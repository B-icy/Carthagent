import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function codexHome(env = process.env, home = homedir()) {
  if (typeof env.CODEX_HOME === 'string' && env.CODEX_HOME.trim()) return env.CODEX_HOME;
  return join(home, '.codex');
}

export function userHooksFile(env = process.env) {
  return join(codexHome(env), 'hooks.json');
}

function powerShellSingleQuoted(value) {
  return `'${value.replace(/['‘’‚‛]/g, quote => quote + quote)}'`;
}

function windowsSiblingPath(cliPath, name) {
  const separator = Math.max(cliPath.lastIndexOf('\\'), cliPath.lastIndexOf('/'));
  return separator === -1 ? name : `${cliPath.slice(0, separator + 1)}${name}`;
}

export function windowsCliCommand({ execPath = process.execPath, cliPath, wrapperPath = windowsSiblingPath(cliPath, 'codex-rewards-hook.ps1'), args = [] }) {
  const script =
    `& ${powerShellSingleQuoted(wrapperPath)} ${powerShellSingleQuoted(execPath)} ${powerShellSingleQuoted(cliPath)} ` +
    `${args.map(powerShellSingleQuoted).join(' ')}; exit $LASTEXITCODE`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encoded}`;
}

export function cliCommand({ execPath = process.execPath, cliPath, platform = process.platform, wrapperPath, args = [] }) {
  if (platform === 'win32') return windowsCliCommand({ execPath, cliPath, wrapperPath, args });
  const suffix = args.map(value => (/^[A-Za-z0-9_-]+$/.test(value) ? value : JSON.stringify(value)));
  return [JSON.stringify(execPath), JSON.stringify(cliPath), ...suffix].join(' ');
}

export function hookCommand({
  execPath = process.execPath,
  cliPath,
  platform = process.platform,
  wrapperPath = windowsSiblingPath(cliPath, 'codex-rewards-hook.cmd'),
}) {
  // Codex already invokes hook commands through cmd.exe on Windows. A nested
  // PowerShell bridge costs most of the three-second SessionEnd budget, while
  // cmd.exe starts quickly and interprets the batch shim. The explicit cmd.exe
  // prefix also works when a hook environment uses PowerShell, whose bare
  // quoted strings are expressions rather than executables. Keep the slower
  // PowerShell bridge only where cmd.exe expansion would corrupt the shim
  // path, for interactive CLI examples, and for recognizing older installs.
  if (platform === 'win32') {
    if (/[%!]/.test(wrapperPath)) {
      return windowsCliCommand({ execPath, cliPath, wrapperPath: windowsSiblingPath(cliPath, 'codex-rewards-hook.ps1'), args: ['hook'] });
    }
    return `cmd.exe /C "${wrapperPath}"`;
  }
  return `${JSON.stringify(execPath)} ${JSON.stringify(cliPath)} hook`;
}

// Build the lifecycle hook entries. All events share one command: the hook
// payload itself carries hook_event_name. PostToolUse/Stop/SessionStart run
// in the background so counting never blocks the session; SessionEnd always
// runs synchronously (3 second cap) and only attempts a final sync.
export function rewardsHooks(command) {
  return {
    PostToolUse: [
      {
        matcher: '^(Bash|apply_patch)$',
        hooks: [{ type: 'command', command, async: true, timeout: 10 }],
      },
    ],
    Stop: [
      {
        hooks: [{ type: 'command', command, async: true, timeout: 10 }],
      },
    ],
    SessionStart: [
      {
        matcher: 'startup|resume',
        hooks: [{ type: 'command', command, async: true, timeout: 10 }],
      },
    ],
    SessionEnd: [
      {
        hooks: [{ type: 'command', command, timeout: 3 }],
      },
    ],
  };
}

function decodedEncodedPowerShell(command) {
  const match = /(?:^|\s)-EncodedCommand\s+(\S+)/i.exec(command);
  if (!match) return '';
  try {
    return Buffer.from(match[1], 'base64').toString('utf16le');
  } catch {
    return '';
  }
}

function isEncodedOurs(command) {
  if (!/^\s*powershell(?:\.exe)?\s/i.test(command)) return false;
  const decoded = decodedEncodedPowerShell(command);
  return decoded.includes('codex-rewards-hook.ps1') && decoded.includes('codex-rewards.mjs');
}

function isOurs(handler) {
  if (typeof handler?.command !== 'string') return false;
  return handler.command.includes('codex-rewards') || isEncodedOurs(handler.command);
}

// Merge our hooks into the user's hooks.json without clobbering unrelated
// hooks. Idempotent: entries from earlier installs are replaced in place.
export function mergeHooks(existing, command) {
  const base = existing && typeof existing === 'object' ? { ...existing } : {};
  const hooks = existing?.hooks && typeof existing.hooks === 'object' ? { ...existing.hooks } : {};
  for (const event of Object.keys(hooks)) {
    if (!Array.isArray(hooks[event])) continue;
    hooks[event] = hooks[event]
      .map(group => {
        if (!group || typeof group !== 'object' || !Array.isArray(group.hooks)) return group;
        return { ...group, hooks: group.hooks.filter(handler => !isOurs(handler)) };
      })
      .filter(group => !group || !Array.isArray(group.hooks) || group.hooks.length > 0);
    if (!hooks[event].length) delete hooks[event];
  }
  const ours = rewardsHooks(command);
  for (const [event, groups] of Object.entries(ours)) {
    hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...groups];
  }
  // hooks.json has a strict schema (description and hooks only) — no marker keys.
  return { description: base.description ?? 'Codex lifecycle hooks.', hooks };
}

export function removeHooks(existing) {
  if (!existing || typeof existing !== 'object') return existing;
  const result = mergeHooks(existing, 'codex-rewards-uninstall-noop');
  for (const event of Object.keys(result.hooks ?? {})) {
    result.hooks[event] = result.hooks[event]
      .map(group => ({ ...group, hooks: Array.isArray(group.hooks) ? group.hooks.filter(handler => !isOurs(handler)) : [] }))
      .filter(group => group.hooks.length > 0);
    if (!result.hooks[event].length) delete result.hooks[event];
  }
  return result;
}

export async function installHooks({ hooksFile = userHooksFile(), command } = {}) {
  await mkdir(dirname(hooksFile), { recursive: true, mode: 0o700 });
  let existing;
  try {
    existing = JSON.parse(await readFile(hooksFile, 'utf8'));
  } catch {
    existing = undefined;
  }
  try {
    await copyFile(hooksFile, `${hooksFile}.bak`);
  } catch {
    /* No previous file to back up. */
  }
  const merged = mergeHooks(existing, command);
  const temporary = `${hooksFile}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  const { rename } = await import('node:fs/promises');
  await rename(temporary, hooksFile);
  return merged;
}

export async function uninstallHooks({ hooksFile = userHooksFile() } = {}) {
  let existing;
  try {
    existing = JSON.parse(await readFile(hooksFile, 'utf8'));
  } catch {
    return false;
  }
  const cleaned = removeHooks(existing);
  await writeFile(hooksFile, `${JSON.stringify(cleaned, null, 2)}\n`, { mode: 0o600 });
  return true;
}
