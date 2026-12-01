import { createCloudProviderConfig, PROVIDER_ID } from './src/provider.js';

export default function carthagentPiCloud(pi) {
  pi.registerProvider(PROVIDER_ID, createCloudProviderConfig());
}
