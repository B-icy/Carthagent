import { homedir } from 'node:os';
import { join } from 'node:path';

export { readJson, withFileLock, writeJson } from '@carthagent/voyages-rewards-core/state';

export function rewardsStateFile(env = process.env, platform = process.platform, home = homedir()) {
  if (typeof env.CARTHAGENT_REWARDS_STATE === 'string' && env.CARTHAGENT_REWARDS_STATE.trim()) return env.CARTHAGENT_REWARDS_STATE;
  const stateHome = typeof env.XDG_STATE_HOME === 'string' && env.XDG_STATE_HOME.trim() ? env.XDG_STATE_HOME : join(home, '.local', 'state');
  return join(stateHome, 'opencode', 'carthagent-rewards.json');
}
