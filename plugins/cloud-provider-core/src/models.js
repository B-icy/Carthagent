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
    for (const field of SERVER_FIELDS) if (model[field] !== undefined) definition[field] = model[field];
    for (const field of ['contextWindow', 'maxTokens']) {
      if (typeof model[field] === 'number' && typeof profile[field] === 'number') definition[field] = Math.min(model[field], profile[field]);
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
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const seen = new Set();
  const models = [];
  for (const item of data) {
    const model = cloudModelDefinition(item);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}
