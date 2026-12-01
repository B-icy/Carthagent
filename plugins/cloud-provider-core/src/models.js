const REASONING_LEVELS = Object.freeze({
  off: null,
  minimal: null,
  low: 'low',
  medium: null,
  high: 'high',
  xhigh: null,
  max: 'max',
});

const CURRENT_PROFILES = Object.freeze({
  'deepseek-v4.1-flash': {
    name: 'DeepSeek V4.1 Flash',
    reasoning: true,
    thinkingLevelMap: { ...REASONING_LEVELS, off: 'none' },
    input: ['text', 'image'],
    compat: { supportsDeveloperRole: false, supportsReasoningEffort: true, thinkingFormat: 'deepseek' },
  },
  'glm-5.3-flash': {
    name: 'GLM 5.3 Flash',
    reasoning: true,
    thinkingLevelMap: REASONING_LEVELS,
    input: ['text', 'image'],
    compat: { supportsReasoningEffort: true, thinkingFormat: 'zai' },
  },
  'glm-5.3': {
    name: 'GLM 5.3',
    reasoning: true,
    thinkingLevelMap: REASONING_LEVELS,
    input: ['text'],
    compat: { supportsReasoningEffort: true, thinkingFormat: 'zai' },
  },
  'kimi-k3': {
    name: 'Kimi K3',
    reasoning: true,
    thinkingLevelMap: REASONING_LEVELS,
    input: ['text'],
    compat: { supportsDeveloperRole: false, supportsReasoningEffort: true, thinkingFormat: 'deepseek' },
  },
});

const SERVER_FIELDS = ['contextWindow', 'maxTokens', 'cost'];

export function cloudModelDefinition(model) {
  const id = typeof model === 'string' ? model : model?.id;
  if (typeof id !== 'string' || !id.trim()) return null;
  const normalizedId = id.trim();
  const profile = CURRENT_PROFILES[normalizedId] || {};
  const suppliedName = typeof model === 'object' && typeof model.name === 'string' && model.name.trim() ? model.name.trim() : '';
  const definition = {
    id: normalizedId,
    name: suppliedName || profile.name || normalizedId,
    reasoning: true,
    input: ['text'],
    output: ['text'],
    contextWindow: 600000,
    maxTokens: 32768,
    ...profile,
  };
  if (model && typeof model === 'object') {
    Object.assign(definition, Object.fromEntries(SERVER_FIELDS.filter(field => model[field] !== undefined).map(field => [field, model[field]])));
    for (const field of ['contextWindow', 'maxTokens']) {
      const serverCap = model[field];
      const profileCap = profile[field];
      if (typeof serverCap === 'number' && typeof profileCap === 'number') definition[field] = Math.min(serverCap, profileCap);
    }
  }
  const cost = definition.cost && typeof definition.cost === 'object' ? definition.cost : {};
  definition.cost = {
    input: Number.isFinite(cost.input) ? cost.input : 0,
    output: Number.isFinite(cost.output) ? cost.output : 0,
    cacheRead: Number.isFinite(cost.cacheRead) ? cost.cacheRead : 0,
    cacheWrite: Number.isFinite(cost.cacheWrite) ? cost.cacheWrite : 0,
  };
  return definition;
}

export function parseCloudModels(payload) {
  const byId = new Map();
  for (const item of Array.isArray(payload?.data) ? payload.data : []) {
    const model = cloudModelDefinition(item);
    if (model && !byId.has(model.id)) byId.set(model.id, model);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}
