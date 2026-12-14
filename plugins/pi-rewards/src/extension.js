import { loginDevice, PROVIDER_ID, refreshDevice } from './auth.js';
import { cloudUrl } from './cloud.js';
import { createRewardsTracker } from './tracker.js';

const STATUS_KEY = 'carthagent-voyages';
const VOYAGES_URL = 'https://carthagent.xyz/voyages/';

function rewardText(goal) {
  const parts = [];
  if (Number.isSafeInteger(goal.coins) && goal.coins > 0) parts.push(`${goal.coins} coins`);
  if (Number.isSafeInteger(goal.xp) && goal.xp > 0) parts.push(`${goal.xp} XP`);
  return parts.length ? ` (+${parts.join(', +')})` : '';
}

export function createPiRewardsExtension(pi, options = {}) {
  const env = options.env ?? process.env;
  const baseUrl = options.baseUrl ?? cloudUrl({}, env);
  let uiContext;
  let startup;
  const tracker = createRewardsTracker({
    ...options,
    baseUrl,
    onStatus(text) {
      if (!uiContext?.hasUI) return;
      const status = typeof text === 'string' && text ? uiContext.ui.theme.fg('dim', text) : undefined;
      uiContext.ui.setStatus(STATUS_KEY, status);
    },
    onGoalsCompleted(goals) {
      if (!uiContext?.hasUI) return;
      const label = goals.length === 1 ? 'goal' : 'goals';
      uiContext.ui.notify(`Voyages ${label} complete: ${goals.map(goal => `${goal.title}${rewardText(goal)}`).join('; ')} — ${VOYAGES_URL}`, 'info');
    },
  });

  pi.registerProvider(PROVIDER_ID, {
    name: 'Carthagent Voyages',
    models: [],
    oauth: {
      name: 'Carthagent Voyages',
      login: callbacks => loginDevice(callbacks, { baseUrl, fetchImpl: options.fetchImpl }),
      refreshToken: (credentials, signal) => refreshDevice(credentials, { baseUrl, fetchImpl: options.fetchImpl, signal }),
      getApiKey: credentials => credentials.access,
    },
  });

  const safely = work => async (event, ctx) => {
    try {
      await work(event, ctx);
    } catch {
      /* Rewards tracking never affects the session. */
    }
  };

  pi.on('session_start', async (_event, ctx) => {
    uiContext = ctx;
    await tracker.add(ctx, { signins: 1 }).catch(() => {});
    if (startup) clearTimeout(startup);
    startup = setTimeout(() => void tracker.sync(ctx).catch(() => {}), 1000);
    startup.unref?.();
  });

  pi.on('tool_execution_start', safely(tracker.toolStart));
  pi.on('tool_execution_end', safely(tracker.toolEnd));
  pi.on('agent_before_settle', safely(tracker.agentBeforeSettle));
  pi.on('agent_settled', safely(tracker.agentSettled));

  pi.on('session_shutdown', async (_event, ctx) => {
    if (startup) clearTimeout(startup);
    startup = undefined;
    try {
      await tracker.sync(ctx, { signal: AbortSignal.timeout(5000), updateUi: false });
    } catch {
      /* Shutdown sync is best effort. */
    }
    tracker.dispose();
    if (uiContext?.hasUI) uiContext.ui.setStatus(STATUS_KEY, undefined);
    uiContext = undefined;
  });

  return tracker;
}
