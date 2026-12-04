const GATEWAY_REQUEST_FIELDS = {
  'chat.completions': new Set([
    'model',
    'messages',
    'temperature',
    'top_p',
    'stop',
    'stream',
    'stream_options',
    'max_tokens',
    'max_completion_tokens',
    'tools',
    'tool_choice',
    'parallel_tool_calls',
    'functions',
    'function_call',
    'response_format',
    'presence_penalty',
    'frequency_penalty',
    'logit_bias',
    'logprobs',
    'top_logprobs',
    'seed',
    'user',
    'store',
    'metadata',
    'service_tier',
    'modalities',
    'audio',
    'prediction',
    'reasoning_effort',
    'reasoning',
    'web_search_options',
    'safety_identifier',
    'thinking',
    'enable_thinking',
    'chat_template_kwargs',
    'prompt_cache_key',
    'prompt_cache_retention',
    'provider',
    'providerOptions',
    'priority',
    'transforms',
    'tool_stream',
  ]),
  responses: new Set([
    'model',
    'input',
    'instructions',
    'temperature',
    'top_p',
    'stream',
    'stream_options',
    'max_output_tokens',
    'tools',
    'tool_choice',
    'parallel_tool_calls',
    'previous_response_id',
    'conversation',
    'reasoning',
    'text',
    'truncation',
    'store',
    'metadata',
    'include',
    'background',
    'service_tier',
    'user',
    'prompt_cache_key',
    'thinking',
  ]),
};
const OUTPUT_MULTIPLIER_FIELDS = new Set(['n', 'best_of']);
const NESTED_MULTIPLIER_FIELDS = new Set([...OUTPUT_MULTIPLIER_FIELDS, 'num_return_sequences', 'num_choices', 'num_completions', 'num_candidates']);

export const integer = (value, name, { minimum = 0 } = {}) => {
  if (!Number.isSafeInteger(value) || value < minimum) throw new TypeError(`${name} must be a safe integer >= ${minimum}`);
  return value;
};

function containsOutputMultiplier(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return false;
  for (const [key, child] of Object.entries(value)) {
    if (NESTED_MULTIPLIER_FIELDS.has(key)) return true;
    if (containsOutputMultiplier(child, depth + 1)) return true;
  }
  return false;
}

export function estimateInputTokens(body) {
  // A token cannot contain more bytes than the complete encoded request. Using
  // UTF-8 bytes therefore deliberately over-reserves without interpreting or
  // retaining customer content.
  return Buffer.byteLength(JSON.stringify(body), 'utf8');
}

function boundOutputTokens(endpoint, request, revision) {
  const limitFields = endpoint === 'responses' ? ['max_output_tokens'] : ['max_tokens', 'max_completion_tokens'];
  for (const field of limitFields) {
    if (!Object.hasOwn(request, field)) continue;
    const supplied = integer(request[field], field, { minimum: 1 });
    if (supplied > Number(revision.max_output_tokens)) throw new Error('max_output_tokens_exceeded');
  }
  const outputField = endpoint === 'responses' ? 'max_output_tokens' : Object.hasOwn(request, 'max_completion_tokens') ? 'max_completion_tokens' : 'max_tokens';
  const outputTokens = Object.hasOwn(request, outputField) ? request[outputField] : Number(revision.default_max_output_tokens);
  request[outputField] = outputTokens;
  for (const field of limitFields) if (field !== outputField) delete request[field];
  return outputTokens;
}

export function boundedGatewayRequest(endpoint, body, revision) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_request_body');
  if (body.model !== revision.alias) throw new Error('model_not_found');
  const allowed = GATEWAY_REQUEST_FIELDS[endpoint] || new Set();
  for (const field of Object.keys(body)) {
    if (!allowed.has(field)) {
      const error = new Error('unsupported_request_parameter');
      error.parameter = field;
      error.multiplier = OUTPUT_MULTIPLIER_FIELDS.has(field);
      throw error;
    }
  }
  for (const field of ['chat_template_kwargs', 'provider', 'providerOptions']) {
    if (containsOutputMultiplier(body[field])) {
      const error = new Error('unsupported_request_parameter');
      error.parameter = field;
      error.multiplier = true;
      throw error;
    }
  }
  const request = structuredClone(body);
  const inputTokens = estimateInputTokens(request);
  if (inputTokens > Number(revision.max_input_tokens)) throw new Error('request_too_large');

  const outputTokens = boundOutputTokens(endpoint, request, revision);
  request.model = revision.upstream_alias;
  return { request, inputTokens, outputTokens };
}
