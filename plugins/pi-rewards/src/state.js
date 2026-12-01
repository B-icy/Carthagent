import { homedir } from 'node:os';
import { join } from 'node:path';

export { readJson, withFileLock, writeJson } from '@carthagent/voyages-rewards-core/state';

export function rewardsStateFile(agentDir, env = process.env, home = homedir()) {
  if (typeof env.CARTHAGENT_PI_REWARDS_STATE === 'string' && env.CARTHAGENT_PI_REWARDS_STATE.trim()) return env.CARTHAGENT_PI_REWARDS_STATE;
  return join(agentDir || join(home, '.pi', 'agent'), 'carthagent-rewards.json');
}
