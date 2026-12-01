# Carthagent Cloud for OpenCode

Carthagent Cloud model access for stock OpenCode. The plugin registers a Carthagent Cloud provider, connects with device authorization, and discovers the current managed models.

## Install

Add the package to OpenCode's global or project configuration:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@carthagent/opencode-cloud"]
}
```

Restart OpenCode, open its integrations/connections UI, and choose **Connect Carthagent Cloud**. Approve the device code in the browser after checking that the access is **Cloud models**.

For a local or development API, configure `apiUrl`:

```jsonc
{
  "plugins": [
    {
      "package": "@carthagent/opencode-cloud",
      "options": { "apiUrl": "http://127.0.0.1:8787" }
    }
  ]
}
```

HTTP is accepted only for loopback development APIs. Carthagent Cloud is a paid hosted model service. Voyages rewards are separate; this package does not count rewards or send coding activity.
