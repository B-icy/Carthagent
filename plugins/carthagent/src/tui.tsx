/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import { Show } from "solid-js";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { nativeLoginProvider, nativeProviderName } from "../../../lib/opencode/provider-policy.mjs";
import { framePrompt } from "../../../lib/tui/framing.mjs";
import { carthagentConfigPath, loadCarthagentConfig, resolveReviewMode, reviewKickoff, saveCarthagentConfig } from "../../../lib/review.mjs";
import {
  COMMANDS,
  NATIVE_COMMAND_COLLISIONS,
  commandErrorMessage,
  helpOptions,
  helpSelectionTarget,
  pluginSlashAvailable,
  slashRegistrations,
  voyagesCommandRoute,
} from "./ui/commands.js";
import { sessionGoalClient } from "./ui/client.js";
import { SessionGoals, type SessionGoal } from "./session-goal-rpc.js";
import { goalStatusText, parseGoalCommand } from "./session-goal.mjs";
import {
  Workspace,
  rpcEventOptions,
  sessionControls,
  workspaceClient,
  shipClient,
  archiveClient,
  cloudAccountText,
  cloudUsageText,
  archiveItemText,
} from "./ui/client.js";
import { independentReviewText } from "./ui/workspace-live.js";
import { findNativeResumeSession } from "./ui/resume-session.mjs";
import { cliConfigDirectory, cliConfigPath, readCliConfig, writeNativeTheme } from "./ui/host-state.js";
import { WorkspacePage } from "./ui/workspace.js";
import { VoyagesPage } from "./ui/voyages.js";
import { DailyGoalsPage } from "./ui/daily-goals.js";
import { DailyGoals, type DailyGoalCompleted } from "./daily-goals-rpc.js";
import { completionMessage } from "./daily-goals.mjs";
import { VoyagesNavigation } from "./ui/voyages-navigation.js";
import { nativeNavigation } from "./ui/native-navigation.js";
import { provisionNativeThemes } from "./ui/theme-provision.mjs";
import { setSessionAutoCompaction } from "./ui/session-preferences.mjs";
import { runModelCommand } from "./ui/model-command.js";
import {
  showNativeReviewOffer,
  createNativeReviewConsumer,
  nativeReviewMode,
  sendNativeReviewKickoff,
  subscribeNativeReviewEvents,
} from "./ui/native-review.mjs";
import { createDeliveryRewardNotice } from "./ui/delivery-reward-notice.mjs";

const THEMES = [
  "carthage",
  "tokyonight",
  "nebula",
  "ember",
  "forest",
  "mono",
  "obsidian",
  "midnight",
  "solarized-dark",
  "nord",
  "contrast-dark",
  "okabe-dark",
  "paper",
  "daylight",
  "solarized-light",
  "contrast-light",
  "okabe-light",
  "solarized",
  "okabe",
  "contrast",
  "system",
];
const OPENCODE_BUILTIN_THEMES = new Set(["opencode", "tokyonight"]);

export default Plugin.define({
  id: "carthagent.tui",
  setup(context) {
    const unregister = context.ui.router.register({
      name: "carthagent",
      render: ({ data }) => (
        <WorkspacePage
          view={String(data?.view ?? "workspace")}
          refreshKey={String(data?.refresh ?? "")}
          sessionID={typeof data?.sessionID === "string" ? data.sessionID : undefined}
          returnSessionID={typeof data?.returnSessionID === "string" ? data.returnSessionID : undefined}
        />
      ),
    });
    const cleanups = [unregister];
    cleanups.push(
      context.ui.router.register({
        name: "voyages",
        render: ({ data }) => (
          <VoyagesPage
            sessionID={typeof data?.sessionID === "string" ? data.sessionID : undefined}
            section={data?.section === "profile" || data?.section === "equipment" ? data.section : undefined}
            claim={data?.claim === true}
          />
        ),
      }),
    );
    cleanups.push(
      context.ui.router.register({
        name: "daily-quests",
        render: ({ data }) => <DailyGoalsPage sessionID={typeof data?.sessionID === "string" ? data.sessionID : undefined} />,
      }),
    );
    const navigation = nativeNavigation(context);
    if (navigation) cleanups.push(navigation.register({ name: "voyages", title: "Voyages", render: (input) => <VoyagesNavigation {...input} /> }));
    const lifecycle = new AbortController();
    cleanups.push(() => lifecycle.abort());
    const [reviewLoopState, updateReviewLoopState] = context.storage.store("carthagent.native-review-loops", { initial: { sessions: [] as string[] } });
    const reviewLoops = new Set<string>(reviewLoopState.sessions);
    const reviewConsumer = createNativeReviewConsumer({
      mode: (sessionID: string) => nativeReviewMode(context.data.session.get(sessionID), loadCarthagentConfig()),
      diff: async (sessionID: string, signal?: AbortSignal) =>
        await context.client.session.diff(
          { sessionID },
          { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) },
        ),
      signal: lifecycle.signal,
      isLoopActive: (sessionID: string) => reviewLoops.has(sessionID),
      setLoopActive: (sessionID: string, active: boolean) => {
        if (active) reviewLoops.add(sessionID);
        else reviewLoops.delete(sessionID);
        void updateReviewLoopState((state) => {
          state.sessions = [...reviewLoops];
        });
      },
      // No formal delivery (unavailable) or a verified one; blocked/unfinished runs are not offered.
      eligible: async (sessionID: string, signal?: AbortSignal) => {
        const delivery = await workspaceClient(context, context.data.session.get(sessionID)?.location).delivery(
          { sessionID },
          signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
        );
        return delivery.status === "unavailable" || delivery.status === "verified";
      },
      offer: async (offer) => showNativeReviewOffer(context.ui.toast, offer),
      kickoff: async (reviewSessionID: string, signal?: AbortSignal) => sendNativeReviewKickoff({ client: context.client, sessionID: reviewSessionID, signal }),
    });
    cleanups.push(() => reviewConsumer.dispose());
    cleanups.push(
      ...subscribeNativeReviewEvents(
        context.data,
        reviewConsumer,
        (error: unknown) => context.ui.toast.show({ message: commandErrorMessage(error), variant: "error" }),
        async (sessionID: string, messageID: string, signal?: AbortSignal) => await context.client.session.message.get({ sessionID, messageID }, { signal }),
      ),
    );
    const rewardNotice = createDeliveryRewardNotice({
      signal: lifecycle.signal,
      delivery: async (sessionID: string, signal?: AbortSignal) =>
        await workspaceClient(context, context.data.session.get(sessionID)?.location).delivery(
          { sessionID },
          signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
        ),
      notify: (message: string) => context.ui.toast.show({ message, variant: "success" }),
    });
    cleanups.push(
      context.data.on("session.execution.succeeded", (event) => {
        void rewardNotice.onSucceeded(event);
      }),
    );
    // A goal completed in any session: a short celebratory toast, nothing more.
    cleanups.push(
      context.client.rpc(DailyGoals).events.on(
        "completed",
        (event) => {
          for (const goal of (event.data as { goals: DailyGoalCompleted[] }).goals)
            context.ui.toast.show({ message: completionMessage(goal), variant: "success" });
        },
        rpcEventOptions(context, lifecycle.signal),
      ),
    );
    // /goal finished, blocked or paused in any session: say so once.
    cleanups.push(
      context.client.rpc(SessionGoals).events.on(
        "changed",
        (event) => {
          const goal = (event.data as { goal: SessionGoal | null }).goal;
          if (goal && goal.status !== "active")
            context.ui.toast.show({ message: goalStatusText(goal), variant: goal.status === "done" ? "success" : "warning" });
        },
        rpcEventOptions(context, lifecycle.signal),
      ),
    );
    const workspaceEvents = context.client.rpc(Workspace);
    cleanups.push(
      workspaceEvents.events.on(
        "updated",
        (event) => {
          // Promise RPC exposes the server event envelope (including location)
          // separately from the declared event data ({ revision }).
          const route = context.ui.router.current();
          const sessionID =
            route.type === "session"
              ? route.sessionID
              : route.type === "plugin" && ["carthagent", "voyages", "daily-quests"].includes(route.name) && typeof route.data?.sessionID === "string"
                ? route.data.sessionID
                : undefined;
          const expected = (sessionID ? context.data.session.get(sessionID)?.location : undefined) ?? context.location ?? context.data.location.default();
          if (event.location?.directory === expected.directory) context.data.project.invalidate();
        },
        rpcEventOptions(context, lifecycle.signal),
      ),
    );
    context.keymap.layer(() => {
      // Reading the route type here re-registers the layer when it changes.
      const route = { type: context.ui.router.current().type };
      return {
        mode: "global",
        priority: 20,
        commands: [
          ...COMMANDS.filter(
            (item) => !NATIVE_COMMAND_COLLISIONS.includes(item.name as (typeof NATIVE_COMMAND_COLLISIONS)[number]) && pluginSlashAvailable(item.name, route),
          ).flatMap((item) => {
            const run = (input?: string) => {
              const report = (error: unknown) => context.ui.toast.show({ message: commandErrorMessage(error), variant: "error" });
              if (item.id === "restart" || item.id === "abort") {
                void dispatch(item.id, input ?? "").catch(report);
                return false;
              }
              return dispatch(item.id, input ?? "")
                .then(() => undefined)
                .catch(report);
            };
            return slashRegistrations(item).map((entry) => ({
              id: `carthagent.${item.id}${entry.idSuffix}`,
              title: `/${item.name}${item.args ? ` ${item.args}` : ""}`,
              description: item.description,
              group: "Carthagent",
              ...(entry.palette ? { palette: true as const } : {}),
              ...(entry.slash ? { slash: entry.slash } : {}),
              run,
            }));
          }),
        ],
      };
    });

    async function dispatch(id: string, input: string) {
      const route = context.ui.router.current();
      const sessionID =
        route.type === "session"
          ? route.sessionID
          : route.type === "plugin" && ["carthagent", "voyages", "daily-quests"].includes(route.name) && typeof route.data?.sessionID === "string"
            ? route.data.sessionID
            : undefined;
      const activeSession = sessionID ? context.data.session.get(sessionID) : undefined;
      const location = activeSession?.location ?? context.location ?? context.data.location.default();
      const arg = input.trim();
      const toast = (message: string, variant: "info" | "success" | "warning" | "error" = "info") => context.ui.toast.show({ message, variant });
      const selectedModel = context.ui.model.current();
      const sessionApi = sessionControls(context, location);
      switch (id) {
        case "voyages":
        case "quests": {
          const route = voyagesCommandRoute(id, arg, sessionID);
          if (route.kind === "error") {
            toast(route.message, "warning");
            return;
          }
          nativeNavigation(context)?.select("voyages");
          context.ui.router.navigate({ type: "plugin", name: route.name, data: route.data });
          return;
        }
        case "goal": {
          const parsed = parseGoalCommand(arg);
          const goals = sessionGoalClient(context, location);
          if (parsed.action === "error") {
            toast(parsed.message, "warning");
            return;
          }
          if (!sessionID) {
            // From home, a new objective starts its own session (selected model, default mode).
            if (parsed.action !== "set") {
              toast("No session is open. Run /goal <objective> to start one, or open a session first.", "warning");
              return;
            }
            const created = await context.client.session.create({
              location: { directory: location.directory },
              title: parsed.objective.slice(0, 60),
              ...(selectedModel
                ? {
                    model: {
                      providerID: selectedModel.providerID,
                      id: selectedModel.modelID,
                      ...(selectedModel.variant ? { variant: selectedModel.variant } : {}),
                    },
                  }
                : {}),
            });
            context.ui.router.navigate({ type: "session", sessionID: created.id });
            const { goal } = await goals.set({ sessionID: created.id, objective: parsed.objective, maxTurns: parsed.maxTurns });
            toast(`Goal set in a new session (up to ${goal?.maxTurns ?? parsed.maxTurns} turns). Esc pauses, /goal clear stops.`, "success");
            return;
          }
          if (parsed.action === "status") {
            toast(goalStatusText((await goals.get({ sessionID })).goal ?? undefined), "info");
            return;
          }
          if (parsed.action === "clear") {
            await goals.clear({ sessionID });
            toast("Goal cleared. Carthagent will not continue on its own.", "success");
            return;
          }
          if (parsed.action === "resume") {
            const { goal } = await goals.resume({ sessionID });
            toast(goalStatusText(goal ?? undefined), "success");
            return;
          }
          const { goal } = await goals.set({ sessionID, objective: parsed.objective, maxTurns: parsed.maxTurns });
          toast(
            `Goal set (up to ${goal?.maxTurns ?? parsed.maxTurns} turns). Carthagent keeps going until it is done; Esc pauses, /goal clear stops.`,
            "success",
          );
          return;
        }
        case "login":
          context.keymap.dispatch("provider.connect", arg ? (nativeLoginProvider(arg)?.id ?? arg) : "carthagent-cloud");
          return;
        case "help":
        case "ctg-help": {
          const selected = helpSelectionTarget(await context.ui.dialog.select({ title: "Commands", placeholder: "Search commands…", options: helpOptions() }));
          if (selected?.type === "host") context.keymap.dispatch(selected.id);
          else if (selected) await dispatch(selected.command.id, "");
          return;
        }
        case "resume": {
          const query = arg.toLowerCase();
          const pageSize = 100;
          const match = query ? await findNativeResumeSession({ query: arg, directory: location.directory, client: context.client }) : undefined;
          if (match) {
            context.ui.router.navigate({ type: "session", sessionID: match.id });
            return;
          }
          if (query) {
            const archived = (await archiveClient(context, location).search({ query: arg, limit: 1 })) as { total: number };
            if (archived.total > 0) {
              toast(
                `“${arg}” matched ${archived.total} legacy archive result(s); archives are read-only and cannot be resumed. Use /archive search ${arg}.`,
                "warning",
              );
              return;
            }
            toast(`No native session matches “${arg}” in ${context.ui.format.path(location.directory)}.`, "warning");
            return;
          }
          let cursor: string | undefined;
          const sessions: Array<{ id: string; title?: string; parentID?: string; time: { updated: number } }> = [];
          do {
            const page = await context.client.session.list({ limit: pageSize, order: "desc", directory: location.directory, ...(cursor ? { cursor } : {}) });
            sessions.push(...page.data.filter((session) => !session.parentID));
            cursor = page.cursor.next ?? undefined;
          } while (cursor);
          const selected = await context.ui.dialog.select({
            title: `Resume session (${sessions.length})`,
            options: sessions.map((session) => ({
              title: session.title ?? session.id,
              value: session.id,
              description: new Date(session.time.updated).toLocaleString(),
            })),
          });
          if (selected) context.ui.router.navigate({ type: "session", sessionID: selected });
          return;
        }
        case "ctg-task": {
          if (!arg) {
            toast("Usage: /ctg-task <task description>.", "warning");
            return;
          }
          const result = await workspaceClient(context, location).createTask({ task: arg }, AbortSignal.timeout(60_000));
          context.ui.router.navigate({ type: "session", sessionID: result.sessionID });
          toast(`Task created in ${context.ui.format.path(result.directory)}.`, "success");
          return;
        }
        case "restart":
          if (!sessionID) {
            toast("Open a session to use /restart", "warning");
            return;
          }
          await context.client.session.interrupt({ sessionID, resume: false });
          toast("Session interrupted", "success");
          return;
        case "theme": {
          const theme = arg.toLowerCase();
          const cliPath = cliConfigPath();
          const currentConfig = await readCliConfig(cliPath);
          const currentTheme = typeof currentConfig.theme === "string" ? currentConfig.theme : currentConfig.theme?.name;
          if (theme) {
            if (!THEMES.includes(theme)) {
              toast(`Unknown theme “${theme}”. Available compatibility names: ${THEMES.join(", ")}.`, "warning");
              return;
            }
            const provisioned: { directory?: string; installed: string[] } = OPENCODE_BUILTIN_THEMES.has(theme)
              ? { installed: [] }
              : await provisionNativeThemes(cliConfigDirectory(), [theme]);
            if (provisioned.installed.length) {
              toast(
                `Installed native theme “${theme}” in ${provisioned.directory ?? cliConfigDirectory()}. Carthagent discovers new theme files at startup; restart the TUI, then run /theme ${theme} again to select it.`,
                "warning",
              );
              return;
            }
            await writeNativeTheme(cliConfigPath(), theme);
            toast(`Theme set to ${theme}`, "success");
            return;
          }
          const selected = await context.ui.dialog.select({
            title: "Themes",
            current: currentTheme,
            options: THEMES.map((name) => ({
              title: name,
              value: name,
              description: name === "carthage" ? "Purple & gold" : undefined,
            })),
          });
          if (selected) {
            const provisioned: { directory?: string; installed: string[] } = OPENCODE_BUILTIN_THEMES.has(selected)
              ? { installed: [] }
              : await provisionNativeThemes(cliConfigDirectory(), [selected]);
            if (provisioned.installed.length) {
              toast(`Installed theme ${selected} — restart ctg to apply`, "warning");
              return;
            }
            await writeNativeTheme(cliPath, selected);
            toast(`Theme set to ${selected}`, "success");
          }
          return;
        }
        case "model":
          await runModelCommand(
            {
              sync: () => context.data.location.model.sync(location),
              list: () => context.data.location.model.list(location) ?? [],
              select: (options) => context.ui.dialog.select({ title: "Select provider model", placeholder: "Search provider/model…", options }),
              switchModel: (target, model) => context.client.session.switchModel({ sessionID: target, model }),
              openNativePicker: (query) => context.keymap.dispatch("model.list", query),
              providerName: nativeProviderName,
              toast,
            },
            { sessionID, arg },
          );
          return;
        case "thinking": {
          if (!selectedModel) {
            toast("Choose a model first.", "warning");
            return;
          }
          const variants = context.ui.model.variant.list();
          const selected = await context.ui.dialog.select({
            title: "Reasoning level",
            current: selectedModel.variant,
            options: [{ title: "Default", value: "" }, ...variants.map((variant) => ({ title: variant, value: variant }))],
          });
          if (selected !== undefined) context.ui.model.variant.set(selected || undefined);
          return;
        }
        case "compact":
          if (!sessionID) {
            toast("/compact requires an open session.", "warning");
            return;
          }
          {
            const result = await sessionApi.compact({ sessionID, ...(arg ? { notes: arg } : {}) });
            toast(
              result.admitted ? "Compaction with notes admitted to the selected session." : "Compaction was not admitted.",
              result.admitted ? "success" : "warning",
            );
          }
          return;
        case "autocompact":
          if (!sessionID) {
            toast("/autocompact requires an open session.", "warning");
            return;
          }
          if (arg && !["on", "off"].includes(arg.toLowerCase())) {
            toast("Usage: /autocompact [on|off]. Bare /autocompact toggles the selected session.", "warning");
            return;
          }
          {
            const action = arg.toLowerCase() || "toggle";
            const enabled = await setSessionAutoCompaction(context.client.session, sessionID, location, action as "on" | "off" | "toggle");
            toast(`Automatic compaction ${enabled ? "enabled" : "disabled"} for this session.`, "success");
          }
          return;
        case "review": {
          if (!sessionID) {
            toast("/review requires an open session.", "warning");
            return;
          }
          if (arg && !["ask", "yes", "no", "status"].includes(arg.toLowerCase())) {
            toast(
              "Usage: /review [ask|yes|no|status]. ask/yes/no sets the Carthagent automatic-review default; bare /review always starts an independent reviewer.",
              "warning",
            );
            return;
          }
          if (arg && ["ask", "yes", "no"].includes(arg.toLowerCase())) {
            const mode = arg.toLowerCase() as "ask" | "yes" | "no";
            const config = saveCarthagentConfig({ review: mode });
            toast(`Automatic fresh-review default saved to ${carthagentConfigPath()}: ${resolveReviewMode(undefined, config)}.`, "success");
            return;
          }
          if (arg.toLowerCase() === "status") {
            toast(
              `Automatic fresh-review default: ${nativeReviewMode(activeSession, loadCarthagentConfig())} (Carthagent profile: ${carthagentConfigPath()}).`,
              "info",
            );
            return;
          }
          {
            reviewConsumer.setLoopActive(sessionID, true);
            try {
              await sendNativeReviewKickoff({ client: context.client, sessionID, signal: lifecycle.signal, prompt: reviewKickoff() });
              toast("Started the PR → fresh-context review → fixes workflow in this session.", "success");
            } catch (error) {
              reviewConsumer.setLoopActive(sessionID, false);
              throw error;
            }
          }
          return;
        }
        case "export":
          if (!sessionID) {
            toast("/export requires an open session.", "warning");
            return;
          }
          {
            const transfer = await context.client.session.export({ sessionID }, { signal: AbortSignal.timeout(60_000) });
            const messages = transfer.messages;
            const session = context.data.session.get(sessionID);
            const title = session?.title ?? "Carthagent session";
            const content = messages
              .map((message) => {
                const who = message.type === "assistant" ? "Assistant" : message.type === "user" ? "You" : message.type;
                const body =
                  message.type === "assistant"
                    ? message.content
                        .map((part) => {
                          if (part.type === "text" || part.type === "reasoning") return part.text;
                          if (part.type === "tool") {
                            const state = part.state;
                            const input = typeof state.input === "string" ? state.input : JSON.stringify(state.input, null, 2);
                            const result =
                              "content" in state && state.content
                                ? `\nOutput: ${state.content.map((item) => (item.type === "text" ? item.text : JSON.stringify(item))).join("\n")}`
                                : "";
                            const failure = state.status === "error" ? `\nError: ${state.error.message}` : "";
                            return `[Tool ${part.name} · ${state.status}]\nInput: ${input}${result}${failure}`;
                          }
                          return "[Unsupported assistant content]";
                        })
                        .join("\n")
                    : message.type === "user" || message.type === "synthetic" || message.type === "system" || message.type === "skill"
                      ? message.text
                      : message.type === "shell"
                        ? `$ ${message.command}\n${message.output?.output ?? ""}`
                        : message.type === "compaction"
                          ? `[Compaction ${message.status}${message.status === "completed" || message.status === "running" ? `: ${message.summary}` : `: ${message.error.message}`}]`
                          : "";
                return body ? `<article><h2>${escapeHtml(who)}</h2><pre>${escapeHtml(body)}</pre></article>` : "";
              })
              .join("\n");
            const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title><style>body{margin:3rem auto;max-width:52rem;padding:0 1rem;background:#160e20;color:#f6f0e7;font:16px/1.6 system-ui}h1{color:#e6c480}article{border-top:1px solid #49364f;padding:1rem 0}h2{color:#c0b3ca;font-size:.9rem}pre{white-space:pre-wrap;font:inherit}</style><h1>${escapeHtml(title)}</h1>${content}</html>`;
            const base = location.directory;
            const safeTitle =
              title
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") || "session";
            const outputPath = resolve(base, arg || `${safeTitle}.html`);
            await writeFile(outputPath, html, { encoding: "utf8", flag: "wx" });
            toast(`Session exported to ${context.ui.format.path(outputPath)}`, "success");
          }
          return;
        case "copy": {
          if (!sessionID) {
            toast("/copy requires an open session.", "warning");
            return;
          }
          const { messages } = await context.client.session.export({ sessionID }, { signal: AbortSignal.timeout(60_000) });
          const latest = messages
            .filter((message) => message.type === "assistant")
            .sort((left, right) => (right.time.completed ?? right.time.created) - (left.time.completed ?? left.time.created))[0];
          const text = latest?.content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n");
          if (!text) {
            toast("No assistant response to copy yet.", "warning");
            return;
          }
          await copyWithHost(text);
          toast("Full assistant response copied.", "success");
          return;
        }
        case "stats": {
          if (!sessionID) {
            toast("/stats requires an open session.", "warning");
            return;
          }
          const session = context.data.session.get(sessionID);
          const cachedCost = context.data.session.cost(sessionID);
          await context.data.session.message.sync(sessionID);
          const messages = context.data.session.message.list(sessionID);
          const assistants = messages.filter((message) => message.type === "assistant");
          const totals = assistants.reduce(
            (sum, message) => {
              const tokens = message.tokens;
              if (tokens) {
                sum.input += tokens.input;
                sum.output += tokens.output;
                sum.reasoning += tokens.reasoning;
                sum.cacheRead += tokens.cache.read;
                sum.cacheWrite += tokens.cache.write;
              }
              if (message.cost !== undefined) sum.cost += message.cost;
              return sum;
            },
            { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
          );
          const hasMessageCost = assistants.some((message) => message.cost !== undefined);
          if (!hasMessageCost && Number.isFinite(cachedCost) && cachedCost > 0) totals.cost = cachedCost;
          const hasCost = hasMessageCost || (Number.isFinite(cachedCost) && cachedCost > 0);
          const hasTokens = assistants.some((message) => message.tokens !== undefined);
          await context.ui.dialog.alert({
            title: "Session stats",
            message: `${session?.title ?? sessionID}\nMessages: ${messages.length} (${assistants.length} assistant)\nInput tokens: ${hasTokens ? totals.input : "not reported"}\nOutput tokens: ${hasTokens ? totals.output : "not reported"}\nReasoning tokens: ${hasTokens ? totals.reasoning : "not reported"}\nCache read/write: ${hasTokens ? `${totals.cacheRead} / ${totals.cacheWrite}` : "not reported"}\nCost: ${hasCost ? `$${totals.cost.toFixed(4)}` : "not reported"}`,
          });
          return;
        }
        case "account": {
          const result = (await shipClient(context, location).account()) as { account: Record<string, unknown> };
          await context.ui.dialog.alert({ title: "Carthagent Cloud account", message: cloudAccountText(result.account) });
          return;
        }
        case "usage": {
          const [accountResult, usageResult] = await Promise.all([
            shipClient(context, location).account() as Promise<{ account: Record<string, unknown> }>,
            shipClient(context, location).usage({ limit: 50 }) as Promise<{ usage: Record<string, unknown> }>,
          ]);
          await context.ui.dialog.alert({ title: "Carthagent Cloud usage", message: cloudUsageText(usageResult.usage, accountResult.account) });
          return;
        }
        case "billing": {
          let [action, plan] = arg.toLowerCase().split(/\s+/).filter(Boolean);
          if (!action) {
            const picked = await context.ui.dialog.select({
              title: "Carthagent Cloud billing",
              options: [
                { title: "Builder", value: "checkout:builder", description: "$10/mo ($1 first month)" },
                { title: "Pro", value: "checkout:pro", description: "$25/mo · 3x Builder" },
                { title: "Max", value: "checkout:max", description: "$50/mo · 8x Builder" },
                { title: "Billing portal", value: "portal:builder", description: "Manage subscription & invoices" },
                { title: "Refresh account", value: "refresh:builder", description: "Sync latest Cloud status" },
              ],
            });
            if (!picked) return;
            [action, plan] = String(picked).split(":");
          }
          plan = plan || "builder";
          if (action === "refresh") {
            const result = (await shipClient(context, location).account()) as { account: Record<string, unknown> };
            await context.ui.dialog.alert({
              title: "Cloud account refreshed",
              message: cloudAccountText(result.account),
            });
            return;
          }
          if (!["checkout", "portal"].includes(action) || !["builder", "pro", "max"].includes(plan)) {
            toast("Usage: /billing [checkout [builder|pro|max]|portal|refresh]", "warning");
            return;
          }
          if (action === "checkout") {
            const { quote } = (await shipClient(context, location).billing({ action: "quote", plan: plan as "builder" | "pro" | "max" })) as {
              quote: { terms: string; changingPlan: boolean };
            };
            const proceed = await context.ui.dialog.confirm({
              title: "Review Cloud plan",
              message: `${quote.terms}\n\n${quote.changingPlan ? "Review proration in your browser before confirming." : "Continue to Stripe checkout."}\nYou can also connect your own provider with /connect.`,
            });
            if (proceed !== true) return;
          }
          const { url } = (await shipClient(context, location).billing({
            action: action as "checkout" | "portal",
            plan: plan as "builder" | "pro" | "max",
          })) as { url: string };
          const { openBrowser } = await import("../../../lib/cloud/client.mjs");
          const opened = await openBrowser(url).catch(() => false);
          await context.ui.dialog.alert({
            title: action === "portal" ? "Cloud billing portal" : "Cloud checkout",
            message: `${opened ? "Opened in your browser" : "Open in your browser:"}\n${url}\n\nRun /billing refresh after payment`,
          });
          return;
        }
        case "logout-cloud": {
          const session = arg || undefined;
          const confirmed = await context.ui.dialog.confirm({
            title: session ? "Revoke Cloud session" : "Sign out of Carthagent Cloud",
            message: session ? `Revoke Cloud session ${session}?` : "Revoke the active Cloud session and remove its Carthagent connection?",
          });
          if (confirmed !== true) return;
          await shipClient(context, location).logout(session ? { session } : {});
          toast(session ? `Revoked Cloud session ${session}.` : "Revoked and removed the active Carthagent Cloud connection.", "success");
          return;
        }
        case "archive": {
          const [operation, ...rest] = arg.split(/\s+/).filter(Boolean);
          const archive = archiveClient(context, location);
          if (operation && !["list", "search", "read", "export"].includes(operation)) {
            toast("Usage: /archive [list|search <query>|read <id>|export <id>].", "warning");
            return;
          }
          if (operation === "search" && !rest.length) {
            toast("Usage: /archive search <query>.", "warning");
            return;
          }
          if (operation === "read" || operation === "export") {
            const id = rest[0];
            if (!id) {
              toast(`Usage: /archive ${operation} <id>.`, "warning");
              return;
            }
            if (operation === "read") {
              const result = (await archive.read({ id })) as { records: unknown[] };
              const content = result.records.map((record: unknown) => JSON.stringify(record)).join("\n") || "Archive is empty.";
              const pageSize = 24000;
              for (let offset = 0; offset < content.length; offset += pageSize) {
                const end = Math.min(offset + pageSize, content.length);
                await context.ui.dialog.alert({
                  title: `Archived session ${id} · characters ${offset + 1}–${end} of ${content.length}`,
                  message: content.slice(offset, end),
                });
                if (
                  end < content.length &&
                  (await context.ui.dialog.confirm({
                    title: "Continue archived session?",
                    message: `Show characters ${end + 1}–${Math.min(end + pageSize, content.length)} of ${content.length}?`,
                    label: { confirm: "Continue", cancel: "Stop reading" },
                  })) !== true
                )
                  break;
              }
            } else {
              const result = (await archive.export({ id, format: "jsonl" })) as { content: string };
              const path = resolve(location.directory, `${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.jsonl`);
              await writeFile(path, result.content, { encoding: "utf8", flag: "wx" });
              toast(`Complete archive export (${Buffer.byteLength(result.content, "utf8")} bytes) saved to ${context.ui.format.path(path)}.`, "success");
            }
            return;
          }
          const query = operation === "search" ? rest.join(" ") : undefined;
          let offset = 0;
          const pageSize = 50;
          while (true) {
            const result = (query ? await archive.search({ query, offset, limit: pageSize }) : await archive.list({ offset, limit: pageSize })) as {
              total: number;
              offset: number;
              limit: number;
              items: Array<Record<string, unknown>>;
            };
            const returned = result.items.length;
            const first = returned ? result.offset + 1 : 0;
            const last = result.offset + returned;
            await context.ui.dialog.alert({
              title: returned
                ? `${query ? "Archive search" : "Archived sessions"} (${first}–${last} of ${result.total})`
                : query
                  ? "Archive search"
                  : "Archived sessions",
              message: result.items.map(archiveItemText).join("\n\n") || (query ? `No archived sessions matched "${query}"` : "No archived sessions"),
            });
            if (!returned || last >= result.total) break;
            const next = await context.ui.dialog.confirm({
              title: "More archived sessions?",
              message: `Showing ${last} of ${result.total}. Load the next page?`,
              label: { confirm: "Next page", cancel: "Done" },
            });
            if (next !== true) break;
            offset += returned;
          }
          return;
        }
        case "demo": {
          const { runOfflineDemo } = await import("../../../lib/opencode/demo.mjs");
          const lines: string[] = [];
          const demoIo = Object.assign(Object.create(console), {
            log: (...values: unknown[]) => {
              lines.push(values.map(String).join(" "));
            },
            error: (...values: unknown[]) => {
              lines.push(values.map(String).join(" "));
            },
          }) as Console;
          let exitCode: number;
          try {
            exitCode = await runOfflineDemo({ io: demoIo, signal: lifecycle.signal });
          } catch (error) {
            if (lifecycle.signal.aborted) return;
            throw error;
          }
          await context.ui.dialog.alert({
            title:
              exitCode === 130
                ? "Carthagent offline demo · cancelled"
                : exitCode === 0
                  ? "Carthagent offline demo · fixture passed"
                  : "Carthagent offline demo · fixture failed",
            message: `${lines.join("\n")}\n\nActual fixture exit status: ${exitCode}\nThis disposable fixture is not evidence about the current workspace.`,
          });
          return;
        }
        case "clear":
          if (!sessionID) {
            toast("/clear requires an open session.", "warning");
            return;
          }
          // Hand off to the registered host action; it owns presentation
          // state and guarantees the durable conversation is untouched.
          context.keymap.dispatch("session.transcript.clear");
          return;
        case "abort":
          if (!sessionID) {
            toast("/abort requires an open session.", "warning");
            return;
          }
          await context.client.session.interrupt({ sessionID, resume: false });
          return;
        case "raw":
          if (!sessionID || !arg) {
            toast("Usage: /raw <prompt> (inside a session).", "warning");
            return;
          }
          await context.client.session.prompt({ sessionID, text: arg, metadata: { "ctg.raw": true } });
          return;
        case "guide":
          if (!sessionID) {
            toast("/guide requires an open session.", "warning");
            return;
          }
          if (!arg) {
            const result = await sessionApi.framing({ sessionID });
            toast(`Carthagent framing ${result.enabled ? "enabled" : "disabled"} for this session.`, "success");
            return;
          }
          await context.client.session.prompt({ sessionID, text: framePrompt(arg) });
          return;
        case "workflow":
        case "architecture":
        case "evidence":
          context.ui.router.navigate({ type: "plugin", name: "carthagent", data: { view: id, ...(sessionID ? { sessionID } : {}) } });
          return;
        case "ctg-workspace":
          context.ui.router.navigate({ type: "plugin", name: "carthagent", data: { view: "workspace", ...(sessionID ? { returnSessionID: sessionID } : {}) } });
          return;
        case "ctg-open": {
          const api = workspaceClient(context, location);
          if (!api) {
            toast("CTG workspace service is unavailable.", "warning");
            return;
          }
          try {
            const snapshot = await api.snapshot();
            const sessions = snapshot.sessions.filter((session) => !arg || `${session.title} ${session.id}`.toLowerCase().includes(arg.toLowerCase()));
            const selected = await context.ui.dialog.select({
              title: "Open CTG session",
              options: sessions.map((session) => ({ title: session.title, value: session.id, description: `${session.status} · ${session.id}` })),
            });
            if (selected) {
              await api.open({ sessionID: selected });
              context.ui.router.navigate({ type: "session", sessionID: selected });
            }
          } catch (error) {
            toast(commandErrorMessage(error), "error");
          }
          return;
        }
        case "ctg-worktree":
          await createWorktree(arg);
          return;
        case "ctg-preview":
        case "ctg-review": {
          if (!sessionID) {
            toast(`Open a session to use /${id}`, "warning");
            return;
          }
          const api = workspaceClient(context, location);
          if (!api) {
            toast("Workspace service unavailable", "warning");
            return;
          }
          try {
            const result = id === "ctg-review" ? independentReviewText(await api.review({ sessionID })) : await api.delivery({ sessionID });
            if (typeof result === "string" || !result) {
              toast(typeof result === "string" ? result : "No status recorded for this session", "info");
              return;
            }
            const delivery = result as unknown as Record<string, unknown>;
            const steps = Array.isArray(delivery.steps) ? delivery.steps : [];
            const checks = Array.isArray(delivery.checks) ? delivery.checks : [];
            const doneSteps = steps.filter((s: Record<string, unknown>) => s?.status === "completed").length;
            const passedChecks = checks.filter((c: Record<string, unknown>) => c?.status === "passed").length;
            const summary = [
              `Status: ${String(delivery.status ?? "unknown")}`,
              `Freshness: ${String(delivery.freshness ?? "unknown")}`,
              `Completion: ${String(delivery.completion ?? "unknown")}`,
              `Gate: ${String(delivery.gate ?? "unknown")}`,
              ...(delivery.goal ? [`Goal: ${String(delivery.goal)}`] : []),
              ...(steps.length ? [`Steps: ${doneSteps}/${steps.length} completed`] : []),
              ...(checks.length ? [`Checks: ${passedChecks}/${checks.length} passed`] : []),
            ].join("\n");
            await context.ui.dialog.alert({ title: "Delivery status", message: summary });
          } catch (error) {
            toast(commandErrorMessage(error), "error");
          }
          return;
        }
      }
    }

    async function createWorktree(input: string) {
      const route = context.ui.router.current();
      const sessionID =
        route.type === "session"
          ? route.sessionID
          : route.type === "plugin" && route.name === "carthagent" && typeof route.data?.sessionID === "string"
            ? route.data.sessionID
            : undefined;
      const selectedLocation = sessionID ? context.data.session.get(sessionID)?.location : undefined;
      const api = workspaceClient(context, selectedLocation);
      if (!api) {
        context.ui.toast.show({ message: "CTG workspace RPC is unavailable; no worktree was created.", variant: "warning" });
        return;
      }
      const [projectID, ...nameParts] = input.trim().split(/\s+/);
      const name = nameParts.join(" ");
      if (!projectID || !name) {
        context.ui.toast.show({ message: "Usage: /ctg-worktree <local-project-id> <name>.", variant: "warning" });
        return;
      }
      try {
        const result = await api.createWorktree({ projectID, name });
        context.ui.toast.show({ message: `CTG worktree created at ${context.ui.format.path(result.directory)}`, variant: "success" });
      } catch (error) {
        context.ui.toast.show({ message: commandErrorMessage(error), variant: "error" });
      }
    }

    async function copyWithHost(text: string) {
      if (Buffer.byteLength(text, "utf8") > 48_000) {
        throw new Error("Reply too large for terminal clipboard — use /export instead");
      }
      if (!context.renderer.isOsc52Supported()) throw new Error("Terminal does not support OSC 52 copy");
      if (!context.renderer.copyToClipboardOSC52(text)) throw new Error("Terminal rejected clipboard copy");
    }

    function escapeHtml(value: string) {
      return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
    }

    cleanups.push(
      context.ui.slot({
        append: "session.panel",
        render: (panel) => (
          <Show when={panel.name === "carthagent.delivery"}>
            <text fg={context.theme.text.base}>Carthagent delivery · session {panel.sessionID} · use /workflow or /evidence for the CTG workspace report</text>
          </Show>
        ),
      }),
    );
    cleanups.push(context.ui.slot({ append: "home.footer.status", render: () => <text fg={context.theme.hue.accent[400]}>◆ CTG</text> }));
    const stopEvents = context.data.listen(({ details }) => {
      if (details.type.startsWith("session.")) {
        const data = (details as unknown as { data?: { sessionID?: string } }).data;
        if (data?.sessionID) context.data.session.invalidate(data.sessionID);
      }
      if (details.type.startsWith("rpc.carthagent.workspace.")) context.data.project.invalidate();
    });
    cleanups.push(stopEvents);
    return () => cleanups.reverse().forEach((cleanup) => cleanup());
  },
});
