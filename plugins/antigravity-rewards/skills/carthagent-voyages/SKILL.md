---
name: carthagent-voyages
description: >-
  Connect, inspect, sync, or disconnect Carthagent Voyages passive rewards.
  Use when the user asks about Voyages, rewards, daily goals, or Carthagent
  connection status in Antigravity.
---

## Instructions

Use the Voyages MCP tools bundled with this plugin. Do not read credential or state files directly.

- To connect, call the `connect` tool and show its verification link and user code exactly. Tell the user to approve Voyages read/write access in the browser, then check `status`.
- To report progress, call `status` and summarize the local counters, goals, and last sync state.
- To flush progress, call `sync`, then `status` if the user asks for updated goals.
- To disconnect, call `disconnect` only when the user explicitly asks.

Counting is passive. Never use these tools to inspect prompts, file contents, command output, or transcripts.
