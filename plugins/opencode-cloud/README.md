# Carthagent Cloud for OpenCode

Carthagent Cloud model access for stock OpenCode. The plugin registers a Carthagent Cloud provider, connects with device authorization, and discovers the current managed models.

## Install

Install the plugin and add it to OpenCode's global configuration:

```sh
opencode plugin add @carthagent/opencode-cloud
```

Then connect with device authorization:

```sh
opencode auth login carthagent-cloud --standalone --method carthagent-cloud-device
```

Approve the device code in the browser after checking that the access is **Cloud models**.

You can also add the package to a project's `plugins` array in `opencode.json`. OpenCode installs project package plugins in the background when it starts, so start OpenCode once and wait for installation to finish before connecting.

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
