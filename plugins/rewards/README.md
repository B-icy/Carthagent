# Carthagent Voyages rewards for OpenCode

A lightweight server plugin for stock OpenCode. It connects to Carthagent Cloud with a Voyages-only device session and reports everyday coding activity as Voyages Daily Goal progress.

It counts:

- one daily sign-in when a session starts
- changed lines from edit, write, multi-edit and patch tools
- test commands, including failing test runs
- completed git commits
- OpenCode tasks that changed code

Counting is passive: there is no review command or extra AI request. When OpenCode's terminal UI is available, a small footer status shows the closest active goal and links to `https://carthagent.xyz/voyages/`; completed goals also show a short success toast.

It does not register a model provider, use Carthagent Cloud model access, read prompts, send file contents, count code reviews, or count verified Ship delivery rewards. Verified delivery still requires the full `ctg` workflow because it depends on declared checks, review evidence, workspace fingerprints and snapshots.

## Install

```sh
opencode plugin add @carthagent/opencode-rewards
```

Restart OpenCode, open its integrations/connections UI, and choose **Connect Carthagent Voyages**. Approve the device code in the browser after checking that the access is **Voyages**.

You can also add the package to a project's `plugins` array in `opencode.json`. OpenCode installs project package plugins in the background when it starts, so start OpenCode once and wait for installation to finish before connecting.

For a local or development API, configure `apiUrl`:

```jsonc
{
  "plugins": [
    {
      "package": "@carthagent/opencode-rewards",
      "options": { "apiUrl": "http://127.0.0.1:8787" }
    }
  ]
}
```

## Data handling

Counters are stored locally in `carthagent-rewards.json` under OpenCode's state directory. The plugin sends only the UTC day and aggregate metric totals to `/v1/voyages/daily-goals/progress`. Voyages keeps the highest total reported for each metric on your account each day, so retries don't count twice. If one laptop reports 5 test runs and another reports 3 on the same day, Voyages counts 5, not 8. The terminal footer receives the same aggregate goal state through OpenCode's plugin RPC; prompts and file contents are not included.

Daily goal counts are client-reported motivational rewards, not verification. Rewards remain small and capped by the Voyages backend.
