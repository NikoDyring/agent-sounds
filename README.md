# Agent Sounds

An Orca plugin that plays a different sound per notification type and per host.

| Type | When | macOS default |
|---|---|---|
| `choice` | the agent asks a multiple-choice question (`AskUserQuestion`) | Glass |
| `permission` | the agent is blocked or waiting on you | Ping |
| `done` | the agent finished | Hero |
| `failed` | the agent finished with an error | Basso |

Open the Agent Sounds panel (bell icon in the right sidebar) and press a sound to pick a file for
it in the system file dialog; the picked sound plays once as a preview.

Or type values in Settings → Plugins → Agent Sounds. A value is a system sound name
(`/System/Library/Sounds` on macOS, `C:\Windows\Media` on Windows; Windows plays `.wav` only), a
full path to a sound file, or `none` for silence.

Per-host sounds go in "Per-host overrides" as JSON, keyed by host id:

```json
{ "ssh:myserver": { "done": "Submarine", "permission": "Funk" } }
```

`orca plugin logs local.agent-sounds` names the host id and file of every notification.

## Install

```sh
orca plugin dev load .     # asks for approval once: it runs code and reads agent status
orca plugin test .
```

Turn off Orca's own notification sound in Settings to avoid hearing two.

## Limits

- Multiple-choice detection uses the `agent.tool.before` hook, which Orca does not run for agents
  on SSH or WSL hosts yet: there a question sounds as `permission`.
- An agent that ends its turn with a plain-text question is `done` to Orca.
