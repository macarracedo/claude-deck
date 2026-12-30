<div align="center">

# Claude Deck

**See how much Claude you have left, right on your Ulanzi D200X.**

Live usage limits for **Claude** and **Antigravity CLI** on physical keys, so you never hit a limit by surprise.

[![CI](https://github.com/macarracedo/claude-deck/actions/workflows/ci.yml/badge.svg)](https://github.com/macarracedo/claude-deck/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/macarracedo/claude-deck)](https://github.com/macarracedo/claude-deck/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<img src="docs/images/deck.jpg" alt="Claude Deck running on an Ulanzi D200X" width="720">

</div>

## Features

- **Claude limits**: 5-hour window, 7-day window and extra usage, with time until reset
- **Antigravity CLI limits**: weekly quota and active conversations
- **Five looks**: bars, ring gauges, concentric rings, plain numbers, and a wide layout for the large key
- **Cycling keys**: press to flip between Claude, Antigravity or both
- **Nothing to set up** if you already use Claude Code: it uses your existing login
- **Starts by itself** with Ulanzi Studio

## Install

You need [Ulanzi Studio](https://www.ulanzi.com/) and a login in [Claude Code](https://claude.com/claude-code). You don't need Node.js or Git.

1. Download [**claude-deck.zip**](https://github.com/macarracedo/claude-deck/releases/latest/download/claude-deck.zip).
2. Open the plugins folder. On Windows, press <kbd>Win</kbd>+<kbd>R</kbd> and paste:

   ```
   %APPDATA%\Ulanzi\UlanziDeck\Plugins
   ```

   On macOS (not tested yet, reports welcome) it is `~/Library/Application Support/Ulanzi/UlanziDeck/Plugins`.
3. Drag the `com.claudedeck.ulanzistudio.claudedeck.ulanziPlugin` folder from the zip into it.
4. Quit Ulanzi Studio from its tray icon and open it again. **Claude Deck** is now in the action list.

To update, do the same and replace the old folder.

## Set up your keys

Drag buttons onto the keys you want in Ulanzi Studio:

<img src="docs/images/studio-layout.png" alt="A page of Claude Deck buttons in Ulanzi Studio" width="480">

Then click a key to choose what it shows. Changes apply immediately.

<img src="docs/images/button-settings.png" alt="Settings of a quota button in Ulanzi Studio" width="520">

| Button | What it does |
|---|---|
| **Token Counter**, **Provider Quota**, **Session Info** | Usage limits. All three have the same options; Session Info starts with both providers, the others start cycling |
| **Agent Status** | Connection state and number of active sessions |
| **Quick Action** | Refresh now, open the dashboard, or flip every cycling key at once |

### Quota button options

| Option | Values |
|---|---|
| Show | Cycle through pages, both providers, Claude, Antigravity CLI, or whichever is closest to its limit |
| Pages | Which views a cycling button includes |
| Style | Bars, ring gauge, concentric rings, numbers only, wide key |
| Window | Automatic, 5 hours or 7 days (Claude only) |
| Metric | % used or % left. Colors always follow % used: amber from 75%, red from 90% |
| On press | Automatic, next page, refresh or open dashboard |

## Dashboard

Open <http://127.0.0.1:17824/settings>, or press a Quick Action key set to **Open dashboard**.

<img src="docs/images/dashboard.png" alt="Claude Deck web dashboard" width="720">

Claude Code's login is the recommended way to connect. You can also enter a claude.ai session key here, but claude.ai currently rejects it from the Node.js version inside Ulanzi Studio. It only works if you [run the bridge yourself](#development) with a recent Node.js:

<img src="docs/images/credentials.png" alt="Credential settings in the dashboard" width="640">

## Privacy

- Everything runs on your computer. There is no Claude Deck server and no telemetry.
- Your Claude credentials are only sent to Anthropic, to read your usage.
- The local bridge listens on `127.0.0.1` and refuses requests from other websites.
- A session key entered in the dashboard is stored unencrypted in `~/.claude-deck/config.json`.

## Troubleshooting

| Problem | Try |
|---|---|
| Claude Deck is not in the action list | Quit Ulanzi Studio from the tray icon, not just its window, and open it again |
| Keys show **OFFLINE** | Wait a few seconds after startup, then check `~/.claude-deck/bridge.log` |
| Claude shows `—` | Run `claude` once to renew your login, then press Refresh |
| Numbers lag a little | Claude usage updates every 5 minutes, because Anthropic limits how often it can be read |
| Antigravity shows `—` | Check that `agy usage --json` works in a terminal, or set its path in the dashboard |

Still stuck? [Open an issue](https://github.com/macarracedo/claude-deck/issues).

## How it works

```
Ulanzi D200X ─ Ulanzi Studio ─ plugin ─ local bridge (127.0.0.1:17824)
                                          ├─ Claude usage API
                                          ├─ agy usage --json
                                          └─ local Claude Code session logs
```

The plugin starts the bridge and stops it when Ulanzi Studio closes. If a bridge is already running, the plugin uses that one.

<details>
<summary><b>HTTP API</b></summary>

| Endpoint | Description |
|---|---|
| `GET /api/providers` | Usage for all providers |
| `GET /api/providers/claude`, `/antigravity` | Usage for one provider |
| `GET /api/tokens?provider=claude` | Compact usage response |
| `GET /api/sessions` | Claude and Antigravity sessions |
| `GET /api/health` | Bridge and provider status |
| `GET /api/config`, `PUT /api/config` | Read (without secrets) or change settings |
| `POST /api/action` | `{ "action": "refresh" }` |

</details>

<details>
<summary><b>Configuration</b></summary>

Settings live in `~/.claude-deck/config.json`. These environment variables override them: `CLAUDE_SESSION_KEY`, `CLAUDE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`, `AGY_BIN`, `CLAUDE_DECK_PORT`.

</details>

## Development

```bash
git clone https://github.com/macarracedo/claude-deck.git
cd claude-deck
npm install
npm run test:plugin      # offline tests
npm run test:providers   # checks your real Claude and Antigravity accounts
npm run install-plugin   # build and install into Ulanzi Studio
npm start                # run the bridge on its own
```

Pushing a `v*` tag builds the plugin and publishes a release. Issues and pull requests are welcome.

## License

[MIT](LICENSE). Claude Deck is an unofficial community project, not affiliated with Anthropic, Google or Ulanzi.
