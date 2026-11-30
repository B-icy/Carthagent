# Carthagent Voyages rewards for OpenCode

A lightweight server plugin for stock OpenCode. It connects to Carthagent Cloud with a Voyages-only device session and reports everyday coding activity as Voyages Daily Goal progress.

It counts:

- changed lines from edit, write, multi-edit and patch tools
- test commands, including failing test runs
- completed git commits
- OpenCode tasks that changed code
- code reviews started with `/carthagent-review`

It does not register a model provider, use Carthagent Cloud model access, read prompts, send file contents, or count verified Ship delivery rewards. Verified delivery still requires the full `ctg` workflow because it depends on declared checks, review evidence, workspace fingerprints and snapshots.

## Install

Add the package to OpenCode's global or project configuration:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@carthagent/opencode-rewards"]
}
```

Restart OpenCode, open its integrations/connections UI, and choose **Connect Carthagent Voyages**. Approve the device code in the browser after checking that the access is **Voyages**.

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

Counters are stored locally in `carthagent-rewards.json` under OpenCode's state directory. The plugin sends only the UTC day and aggregate metric totals to `/v1/voyages/daily-goals/progress`. The backend keeps the maximum total it has seen for each day, so retries cannot double-count progress.

Daily goal counts are client-reported motivational rewards, not verification. Rewards remain small and capped by the Voyages backend.
