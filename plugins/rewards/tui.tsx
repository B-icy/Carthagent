/** @jsxImportSource @opentui/solid */
import { Plugin } from '@opencode/plugin/tui';
import { createSignal } from 'solid-js';
import { goalBar, goalProgressLabel, mergeGoals } from './src/goals.js';
import { Rewards } from './src/rpc.js';

const FALLBACK_VOYAGES_URL = 'https://carthagent.xyz/voyages/';

type RewardMetrics = Record<'lines' | 'tests' | 'reviews' | 'commits' | 'tasks' | 'verified' | 'signins', number>;
type RewardGoal = {
  id: string;
  metric: keyof RewardMetrics;
  tier: 'normal' | 'bigger' | 'stretch';
  title: string;
  target: number;
  progress: number;
  completed: boolean;
  coins: number;
  xp: number;
};
type RewardsSnapshot = {
  connected: boolean;
  available: boolean;
  day: string;
  endsAt: string;
  voyagesUrl: string;
  goals: RewardGoal[];
  local: RewardMetrics;
};
type CompletedGoal = Pick<RewardGoal, 'id' | 'tier' | 'title' | 'coins' | 'xp'>;

function activeGoal(goals: RewardGoal[]) {
  return goals.filter(goal => !goal.completed).sort((a, b) => b.progress / b.target - a.progress / a.target)[0];
}

function statusLabel(snapshot: RewardsSnapshot | undefined) {
  if (!snapshot) return 'Voyages · loading';
  if (!snapshot.connected) return 'Voyages · connect';
  if (!snapshot.available) return 'Voyages · unavailable';
  const goals = mergeGoals(snapshot.goals, { metrics: snapshot.local });
  if (!goals.length) return 'Voyages · no goals';
  const active = activeGoal(goals);
  if (!active) return 'Voyages · complete';
  return `Voyages ${goalBar(active, 4)} ${goalProgressLabel(active)}`;
}

export default Plugin.define({
  id: 'carthagent-rewards.tui',
  setup(context) {
    const lifecycle = new AbortController();
    const [snapshot, setSnapshot] = createSignal<RewardsSnapshot>();
    const cleanups = [() => lifecycle.abort()];
    const rpc = () => context.client.rpc(Rewards);
    const location = () => context.location ?? context.data.location.default();
    const refresh = async () => {
      try {
        const next = (await rpc().snapshot({}, { location: location(), signal: AbortSignal.timeout(10_000) })) as RewardsSnapshot;
        if (!lifecycle.signal.aborted) setSnapshot(next);
      } catch {
        /* Passive rewards never interrupt the terminal UI. */
      }
    };
    void refresh();
    cleanups.push(context.data.on('integration.updated', () => void refresh()));
    cleanups.push(
      rpc().events.on(
        'updated',
        event => {
          setSnapshot((event.data as { snapshot: RewardsSnapshot }).snapshot);
        },
        { signal: lifecycle.signal },
      ),
    );
    cleanups.push(
      rpc().events.on(
        'completed',
        event => {
          const data = event.data as { goals?: CompletedGoal[]; voyagesUrl?: string };
          const goals = Array.isArray(data.goals) ? data.goals : [];
          for (const goal of goals) {
            context.ui.toast.show({
              title: 'Daily goal complete',
              message: `${goal.title} · +${goal.coins} coins, +${goal.xp} XP\n${data.voyagesUrl || FALLBACK_VOYAGES_URL}`,
              variant: 'success',
              duration: 8000,
            });
          }
        },
        { signal: lifecycle.signal },
      ),
    );
    const renderStatus = () => (
      <text fg={context.theme.hue.accent[400]} wrapMode="none">
        <a href={snapshot()?.voyagesUrl || FALLBACK_VOYAGES_URL}>{statusLabel(snapshot())}</a>
      </text>
    );
    cleanups.push(context.ui.slot({ append: 'prompt.footer.status', render: renderStatus }));
    return () => cleanups.reverse().forEach(cleanup => cleanup());
  },
});
