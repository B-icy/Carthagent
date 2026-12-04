import { getAgentDir, readStoredCredential } from '@earendil-works/pi-coding-agent';
import { PROVIDER_ID } from './src/auth.js';
import { createPiRewardsExtension } from './src/extension.js';

export default function carthagentPiRewards(pi) {
  createPiRewardsExtension(pi, {
    agentDir: getAgentDir(),
    readCredential: () => readStoredCredential(PROVIDER_ID),
  });
}
