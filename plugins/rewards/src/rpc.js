import { Rpc } from '@opencode/plugin/rpc';

const text = { type: 'string', maxLength: 512 };
const count = { type: 'integer', minimum: 0, maximum: 100000 };
const bool = { type: 'boolean' };
const metric = { type: 'string', enum: ['lines', 'tests', 'reviews', 'commits', 'tasks', 'verified', 'signins'] };
const tier = { type: 'string', enum: ['normal', 'bigger', 'stretch'] };
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const metrics = object({
  lines: count,
  tests: count,
  reviews: count,
  commits: count,
  tasks: count,
  verified: count,
  signins: count,
});

const goal = object({
  id: text,
  metric,
  tier,
  title: text,
  target: { ...count, minimum: 1 },
  progress: count,
  completed: bool,
  coins: count,
  xp: count,
});

const snapshot = object({
  connected: bool,
  available: bool,
  day: text,
  endsAt: text,
  voyagesUrl: text,
  goals: { type: 'array', maxItems: 10, items: goal },
  local: metrics,
});

const completedGoal = object({
  id: text,
  tier,
  title: text,
  coins: count,
  xp: count,
});

export const Rewards = Rpc.define({
  id: 'carthagent.rewards',
  methods: {
    snapshot: {
      input: { type: 'object', additionalProperties: false },
      output: snapshot,
    },
  },
  events: {
    updated: { schema: object({ snapshot }) },
    completed: { schema: object({ goals: { type: 'array', minItems: 1, maxItems: 10, items: completedGoal }, voyagesUrl: text }) },
  },
});
