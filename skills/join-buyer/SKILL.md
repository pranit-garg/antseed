---
name: join-buyer
description: Set the user up with their own Antseed gateway and show it working on free models before they spend anything, then connect their coding tools and agents with an Antseed API key and help them fund it for every model. Use when the user asks to install Antseed, try Antseed, become an Antseed buyer, use Antseed from the CLI, route a tool or agent through Antseed, or fund Antseed.
---

# Join Antseed with a Gateway

Set the user up to use AI models from the Antseed peer-to-peer network through their own **gateway**. This file is also served at https://antseed.com/skill.md. Per-tool setup pages live at https://antseed.com/integrations.

The result is an OpenAI- and Anthropic-compatible API at `http://localhost:8379/v1` (or `https://<domain>/v1` on a server), protected by Antseed API keys, plus a web console at `/console` for funding, keys, models and the request log.

## How this setup feels to the user

You do the work; the user watches it work. Keep to this order:

1. **You install everything.** No browser, no account, no wallet.
2. **The user sees a real answer, free.** A free model answers in this chat, with the seller and a cost of $0.00. If a free image model is up, they also get a picture.
3. **The user sees what they have access to:** how many models and providers, and that images, videos and speech are there too.
4. **You hand over the base URL, the key and a model, and set up the tools they use.**
5. **Only then: "To use all models, add funds."** This is the first time the user opens the console.
6. **After funding, you ask what matters most** (cost, quality or speed) and set routing to match.

Steps 1–4 never wait on the user except for the tool question. Talk in short lines and lead with results.

## Picture

```
Your tool / agent  →  gateway :8379 (API keys, budgets, console)  →  buyer :8377  →  Antseed P2P  →  Provider peer
```

- The gateway checks the API key, applies budgets and routing policies, logs the request and hands it to the buyer. `antseed gateway start` starts the buyer too.
- The buyer discovers providers over the DHT, opens a payment channel per provider and signs a per-request voucher. Providers do all on-chain work; the wallet never needs ETH.
- Payment is per request in USDC on Base, from the workspace's wallet. Funds can come from a card checkout in the console or from USDC sent on Base. Nothing is prepaid to Antseed.

## Prerequisites

- macOS or Linux, Node.js 20+ and `npm` (the installer handles a Linux server with systemd itself), `curl` and `jq`.
- No account and no funds. Models that a seller serves for free work right away.

## Parameters

Use these values; ask the user only for what you cannot infer:

- `where`: `local` (default: this computer) or `server` (an always-on Linux host)
- `domain`: for `server`, a hostname whose DNS points at the server, to serve HTTPS. Without it the gateway listens only on the server.
- `tools`: what to connect, asked in Step 6: `claude-code`, `codex`, `opencode`, `cursor`, `hermes`, `openclaw`, `python`, `curl` or `any` (any OpenAI-compatible client)

Below, `$BASE` is the gateway's address without `/v1`: set `BASE=http://localhost:8379` locally, or `BASE=https://<domain>` on a server, in each shell you use. On a server installed with an encrypted wallet passphrase, run CLI commands as `sudo antseed …`.

## Step 0: Check that this is the right machine

The gateway has to stay on. Its buyer finds sellers over UDP and calls them over direct TCP. So it runs on the user's own computer or on a server. What decides is where your commands run, not where the user is typing. Check before you install anything:

```bash
echo "claude_cloud=${CLAUDE_CODE_REMOTE:-unknown}"; uname -s
```

- **Your commands run in a hosted cloud session**: Claude Code in the cloud (`claude_cloud=true`; only `true` proves anything), Codex cloud, or another temporary container that a service started for this chat. Stop here. These sessions let out only web requests through a proxy, so the buyer finds no sellers, and they pause when the chat goes quiet. Don't install, and don't change the session's network settings. Send the handoff.
- **You can't run commands** (a chat app): don't describe anything as set up, and don't walk the user through terminal commands. Send the handoff.
- **Your commands run on the user's own computer or their own server**: go on to Step 1. This holds when they write to you from a phone (Claude Code Remote Control, or Codex connected to a computer): everything works, and the first free answer reaches them on the phone. Read "When the user is on a phone" below.
  `claude_cloud=unknown` is normal here. `Darwin`, a desktop session, or a home folder with the user's own files and tools means their computer.
- **None of these signs fits**: treat it as a hosted session and send the handoff.

The handoff, in the user's language, with nothing else around it:

> Antseed runs on your computer, and I can't reach it from here. Send this line to your computer and paste it into Claude Code, Codex or any agent there:
>
> `Set up Antseed for me: https://antseed.com/skill.md`
>
> Already use your computer from this phone in Claude Code or Codex? Pick the computer there instead of the cloud and paste the same line. It has to be awake.

If the user says they already have a gateway on a server with a domain, skip the install: ask for its base URL and an API key, and go to Step 6. From a hosted cloud session this works once the user allows that domain in the session's network settings.

### When the user is on a phone

- A `localhost` address opens only on the computer. Say "on your computer" beside every one you give.
- Write for a small screen and in plain words: what works now, and the one thing they can do next. When you set up their tools yourself, skip the Step 6 block and give the commands to type instead, such as `codex --profile antseed`.
- Don't print the API key for a tool you set up yourself: say it is saved in `~/.antseed/first-key.secret` on the computer.
- When you connect the agent they are talking to you through, keep its current model as the default and add Antseed beside it, as a separate profile or command. If the gateway stops, they can still reach you. Say that a new chat is needed to use it.
- For funds, offer USDC on Base first and give the address as plain text (`antseed buyer balance --json | jq -r .address`; `antseed buyer deposit` draws a QR code, which a chat can't show): it works from the phone. For a card, say "Tell me when you're at your computer and I'll make you a link", and make the link only then, because it works once and for an hour.
- The gateway works while the computer is awake, and a closed laptop lid usually ends that. Say it once, in Step 6. For a gateway that is always on, offer https://antseed.com/docs/gateway/migrate.

## Step 1: Install and start the gateway

Install without opening a browser: the console comes later, when the user funds.

```bash
curl -fsSL https://antseed.com/install.sh | ANTSEED_INSTALL_NO_OPEN=1 bash
```

- **macOS, a Linux desktop session or WSL**: installs `@antseed/cli` with npm for this user (no sudo), starts `antseed gateway start` in the background and waits until the buyer has discovered sellers. Add `--local` to force this anywhere: `… | ANTSEED_INSTALL_NO_OPEN=1 bash -s -- --local`.
- **Linux with systemd and no desktop session (e.g. over SSH)**: runs the server installer with `sudo`, which installs the gateway and buyer as services. For HTTPS at a hostname: `curl -fsSL https://antseed.com/install.sh | bash -s -- --domain <host>`. Its summary includes a first API key labelled `admin` (shown once): it is the user's, so hand it over in Step 6 and do not use it for tools. See https://antseed.com/docs/gateway/server.

The installer prints a console setup link. **Do not show it to the user yet and never open it yourself.** It expires in an hour; Step 7 makes a fresh one.

Manual alternative (any machine with Node.js):

```bash
npm install -g @antseed/cli@latest --allow-scripts=@antseed/node,better-sqlite3,node-datachannel
antseed gateway start          # also starts the buyer; run it in the background and keep it running
```

If the installer stops with `Could not locate the bindings file`, npm 12 skipped the CLI's database and networking modules. Run the `npm install` line above, which allows them, then run the installer again.

Installs take 1–3 minutes; use a long timeout. Right after start the buyer is still discovering sellers: a model it has not found yet answers `503` with `Retry-After`. Wait a few seconds and retry.

## Step 2: Check the balance and choose free first

The Default workspace pays from the buyer's `default` wallet:

```bash
antseed buyer balance --json
# {"address": "0x…", "walletUSDC": "0.00", "depositsAvailable": "0.00", "depositsReserved": "0.00"}
```

- **`depositsAvailable` and `walletUSDC` are both zero, or the command can't fetch the balance twice in a row** (a new user): turn on **free sellers first**, so automatic routing tries a free seller before a paid one:

  ```bash
  antseed gateway settings set-buyer --prefer-free on
  ```

  The buyer applies it at once. It ranks free sellers first and blocks nothing, so nothing needs undoing after a deposit. An empty wallet cannot pay a seller, so nothing is spent.
- **Either is above zero**: the user already has funds (USDC in the wallet is deposited by the running buyer on its own). Skip free first: do Steps 3–6, then go straight to Step 8.

## Step 3: Create an API key

```bash
umask 077
antseed gateway key create --label "<first tool, or 'My agent'>" --json > ~/.antseed/first-key.json
jq -r .apiKey ~/.antseed/first-key.json > ~/.antseed/first-key.secret
jq -r .id ~/.antseed/first-key.json      # the key id, for logs and limits
rm ~/.antseed/first-key.json
```

Read the secret from that file whenever you need it (`ANTSEED_API_KEY="$(cat ~/.antseed/first-key.secret)"`). Do not print it until the handoff in Step 6. Create the key with no spend limit: a $0 limit would keep refusing paid models after the user funds.

## Step 4: The first answer, free

Pick a free text model that automatic routing will use (free, and at or above the default minimum trust score of 60). Prefer one that can use tools, so it also suits coding agents:

```bash
export ANTSEED_API_KEY="$(cat ~/.antseed/first-key.secret)"
curl -s "$BASE/v1/models" -H "Authorization: Bearer $ANTSEED_API_KEY" > /tmp/antseed-models.json
jq -r '[.data[] | select(.type == "text" and any(.peers[]; .inputUsdPerMillion == 0 and .outputUsdPerMillion == 0 and (.effectiveReputationScore // 0) >= 60))]
       | (map(select(.capabilities.tool_use == true)) + .) | .[0].id // empty' /tmp/antseed-models.json
```

If nothing comes back, wait 30 seconds and run both commands again, for up to two minutes. A model is listed only once the buyer has found a seller for it and read that seller's trust score, so the list fills in stages. If `/v1/models` is still empty after that, see what is missing:

```bash
curl -s http://localhost:8377/_antseed/status | jq .peerCount
```

- **`0`**: the network is blocked, not slow. The firewall, VPN or hosted session you run in stops UDP or outgoing TCP. Say that, stop, and don't mention funds: they would not help. In a hosted session, send the Step 0 handoff.
- **Above `0`**: sellers answer, but their trust scores can't be read yet, which comes from the Base network. Say so, wait another minute and try once more. If the list is still empty, say that Antseed is set up but can't pick a provider yet, don't mention funds, and offer to check again later.

If there are models but no free one after two minutes, say so in one line and go to Step 5 and Step 7.

Ask it something that shows it off in one short answer, in the user's language: a two-line summary of what the user is working on (look at the current folder), or a short poem about their project. Stream nothing; keep the reply small:

```bash
jq -n --arg model "<free model>" --arg prompt "<your prompt>" \
  '{model: $model, max_tokens: 300, messages: [{role: "user", content: $prompt}]}' \
| curl -s "$BASE/v1/chat/completions" -H "Authorization: Bearer $ANTSEED_API_KEY" -H "Content-Type: application/json" -d @- \
| jq -r '.choices[0].message.content // .error.message'
```

Then read the request from the gateway's log:

```bash
antseed gateway logs --key <keyId> --limit 5
# time  tag  status  key  model  seller  latency  in/out tokens  cost
```

Take the newest line that names your model: listing the models is logged too. A `-` in the cost column means nothing was charged.

Show the user, in a few lines: the answer, the model, the seller (the shortened peer id from the log), the response time and **cost: $0.00**. One sentence: "That ran on a seller in the Antseed network, through your own gateway, for free."

### A free picture, when there is one

```bash
jq -r '[.data[] | select(.type == "image" and any(.peers[]; .maxImageUsdPerImage == 0 and (.effectiveReputationScore // 0) >= 60))] | .[0].id // empty' /tmp/antseed-models.json
```

If that prints a model, make one picture tied to the user's project (a logo idea, a cover, a mascot) and save it; never print the base64:

```bash
jq -n --arg model "<free image model>" --arg prompt "<your prompt>" '{model: $model, prompt: $prompt, n: 1, response_format: "b64_json"}' \
| curl -s "$BASE/v1/images/generations" -H "Authorization: Bearer $ANTSEED_API_KEY" -H "Content-Type: application/json" -d @- > /tmp/antseed-image.json
jq -r '.data[0].b64_json // .images[0] // empty' /tmp/antseed-image.json | base64 --decode > ./antseed-first-image.png
rm /tmp/antseed-image.json
```

On a local machine open it (`open` on macOS, `xdg-open` on Linux); on a server give the path. For a user on a phone, show it in the chat if your tools can, and otherwise skip it. If the request fails or no image model is free, skip it silently: images come up again in Step 5.

## Step 5: Show what the network offers

Count the live catalog and show it as a short list. Never quote numbers from memory or from this file; the network changes all the time.

```bash
jq '{
  providers: ([.data[].peers[].peerId] | unique | length),
  types: (.data | group_by(.type) | map({
    type: .[0].type,
    models: length,
    providers: ([.[].peers[].peerId] | unique | length),
    free_models: (map(select(.type as $type | any(.peers[];
      ($type == "text" and .inputUsdPerMillion == 0 and .outputUsdPerMillion == 0)
      or ($type == "image" and .maxImageUsdPerImage == 0)))) | length),
    examples: (map(.id) | .[0:4])
  }))
}' /tmp/antseed-models.json
```

Leave out the `decision` type (routing services) and any type with no models. Present it like this, with the real numbers:

> **What your gateway can reach right now**
> - **Text:** N models from M providers, K of them free right now: e.g. `deepseek-v4-flash`, `kimi-k2.6`, `gpt-oss-120b`
> - **Images:** N models, e.g. `qwen-image`
> - **Videos:** N models, priced per second of video
> - **Speech:** N models
>
> Use a model by its id and the gateway picks the best provider each time, failing over when one drops.

For one model's prices and providers: `antseed gateway routing preview --model <id>`. Use the model ids that are actually in the list. `rm /tmp/antseed-models.json` when done.

## Step 6: Hand over, then set up the user's tools

Give the user everything in one block, the secret exactly once (when they are on a phone, say where it is saved instead, unless they ask for it):

> **Your Antseed gateway**
> - Base URL: `$BASE/v1` (Anthropic-format tools: `$BASE`)
> - API key: `antseed_…` (save it now, it is not shown again; it is also in `~/.antseed/first-key.secret`)
> - Model: `<free model>`
> - Console: `$BASE/console` (you'll open it when you add funds)

On a server, also hand over the `admin` key from the installer summary.

Then ask **"What do you want to use it for?"** and offer what people use Antseed for:

| Use | What you set up |
|---|---|
| Coding agents: Claude Code, Codex, OpenCode, Cursor | the tool's config, below |
| Always-on agents: Hermes, OpenClaw | the `hermes-antseed` / `openclaw-antseed` skill |
| Your own app or script | `OPENAI_BASE_URL` + key; one key per app, each with its own budget and routing |
| Images and videos | `gh skill install Antseed/antseed antseed-images` and `antseed-videos` |
| A second opinion from another model | `gh skill install Antseed/antseed antseed-ask` |

**Keep it on.** The gateway the installer starts on a computer ends when the computer restarts. Before you set up the tools, offer once to keep it on: with the user's yes, stop it and install the background service, which starts at login:

```bash
kill "$(cat ~/.antseed/gateway.pid)" && sleep 5 && antseed gateway service install
```

If that fails, bring the gateway back yourself and say that it has to be started again after a restart:

```bash
nohup antseed gateway start >> ~/.antseed/gateway.log 2>&1 < /dev/null & echo $! > ~/.antseed/gateway.pid
```

Set up only what the user picks, then send one prompt through each tool to show it works. Each tool can get its own key (`antseed gateway key create --label "<tool>"`), so its usage shows up separately in the log.

Models: a bare id (`deepseek-v4-flash`) lets the gateway pick the provider and fail over. `<peerId>@<model>` pins one provider; use it only when the user asks to pin. Until the user funds, use the free model from Step 4.

**Make it last.** An `export` ends with the shell you ran it in, and a tool the user opens tomorrow has no key. Save the variables a tool needs in the profile of the user's shell (`~/.zshrc` or `~/.bashrc`, see `echo $SHELL`), and read the key from its file so the secret is not copied:

```bash
export ANTSEED_API_KEY="$(cat ~/.antseed/first-key.secret)"
```

### Any OpenAI-compatible tool or SDK (Cursor, Python, JS)

```bash
export OPENAI_BASE_URL=http://localhost:8379/v1
export OPENAI_API_KEY="$ANTSEED_API_KEY"
```

```python
import os
from openai import OpenAI
client = OpenAI(base_url="http://localhost:8379/v1", api_key=os.environ["ANTSEED_API_KEY"])
r = client.chat.completions.create(model="deepseek-v4-flash", messages=[{"role": "user", "content": "Hello"}])
```

### Anthropic-format clients (Claude Code, Anthropic SDK)

The base URL has **no** `/v1`. Use a bearer token (`ANTHROPIC_AUTH_TOKEN` / `authToken`), not `ANTHROPIC_API_KEY`, which is sent as `x-api-key` and rejected by the gateway.

```bash
export ANTHROPIC_BASE_URL=http://localhost:8379
export ANTHROPIC_AUTH_TOKEN="$ANTSEED_API_KEY"
export ANTHROPIC_MODEL=deepseek-v4-flash
claude
```

Don't put these in the user's shell profile unless they want every Claude Code session on Antseed. To keep their usual `claude` as it is, save a second command there instead. The two extra variables keep background tasks and subagents on the same model:

```bash
claude-antseed() {
  ANTHROPIC_BASE_URL=http://localhost:8379 ANTHROPIC_AUTH_TOKEN="$(cat ~/.antseed/first-key.secret)" \
  ANTHROPIC_MODEL=<free model> ANTHROPIC_DEFAULT_HAIKU_MODEL=<free model> CLAUDE_CODE_SUBAGENT_MODEL=<free model> \
  claude "$@"
}
```

### Codex

Use a preset as the model: `@preset/<slug>` is a model with default parameters and a routing policy, so changing models later is one command and no config edit:

```bash
antseed gateway preset create --slug coder --name Coder --model <free model>
```

Then add a provider to `~/.codex/config.toml` (run `mkdir -p ~/.codex` first):

```toml
[model_providers.antseed]
name = "Antseed gateway"
base_url = "http://localhost:8379/v1"
env_key = "ANTSEED_API_KEY"
wire_api = "responses"
```

Put the model in its own profile, `~/.codex/antseed.config.toml`, so the user's default stays as it is and `codex --profile antseed` uses Antseed:

```toml
model = "@preset/coder"
model_provider = "antseed"
```

Only if the user wants Antseed for every Codex session, put those two lines at the top of `~/.codex/config.toml` instead. Codex and Claude Code both warn that they don't know the model; that is expected. Codex stops with ``Missing environment variable: `ANTSEED_API_KEY` `` when the key is not in its environment (see "Make it last").

The `antseed claude | codex | opencode` wrappers target the local buyer proxy and send a placeholder key. Against the gateway, configure the tools directly as above.

### Hermes and OpenClaw

Use the dedicated skills, which cover their provider schemas: `skills/hermes-antseed` and `skills/openclaw-antseed` in the Antseed repository. Give them the gateway base URL and API key. See https://antseed.com/docs/agents.

### Image, video and ask skills

They call the gateway when these are set, in the shell profile the user's agent reads:

```bash
export ANTSEED_PROXY_URL=http://localhost:8379     # no /v1
export ANTSEED_API_KEY=antseed_…
```

### Agents on another machine

A local gateway is only reachable on its own machine. For agents elsewhere, run the gateway on a server with `--domain` (Step 1), or move the local one there: https://antseed.com/docs/gateway/migrate.

## Step 7: To use all models, add funds

Once the user has used it, say it in one line: **"To use all models, add funds."** Paid models include the larger text models, every video model and most image models. Then make a fresh console link:

```bash
antseed gateway console-link
# Console setup link (single use, valid for 1 hour):
#   http://localhost:8379/console/setup#…
```

Give the user the link with the two ways to pay:

1. They open the link (a `localhost` link only on the computer the gateway runs on) and click **Create a passkey** (or **Sign in with a wallet**). Whoever claims the console owns the workspace wallets, so **never open the link or register a passkey yourself**.
2. In **Wallet & Funding**, **Add funds**:
   - **Card**: a Crossmint checkout in the console, $1–$200 per payment (not available in every region), or
   - **USDC on Base**: sent to the workspace's address shown with a QR code, from an exchange withdrawal or another wallet. The first deposit into a wallet must be at least $1.

For USDC only, you can also show the address and QR here: `antseed buyer deposit --no-watch`. Card checkout is only in the console.

Passkeys are bound to the hostname they were made on: they work on `localhost` and `https://` hostnames, not on bare IP addresses or plain-HTTP hostnames. For a server without `--domain`, have the user forward the port and open the link on their machine: `ssh -N -L 8379:127.0.0.1:8379 <user>@<server>`. If the console already has an owner, `console-link` prints its URL instead; `antseed gateway console-link --recover` gives a recovery link.

**Never send funds yourself and never suggest an amount**; the user decides. If the user doesn't want to fund now, stop here: everything set up so far keeps working on free models. Details: https://antseed.com/docs/gateway/funding.

When the user says they paid, check `antseed buyer balance --json` every 30 seconds until `depositsAvailable` is above zero (a card payment can take a few minutes), then go on.

## Step 8: Ask what matters most, and set routing

Ask one question: **"What matters most to you: lowest cost, best quality, or speed?"** Then apply it:

| Answer | Commands | Model advice |
|---|---|---|
| Lowest cost | `antseed gateway routing set --merge --sort price` (keep free first on) | keep the current model |
| Best quality | `antseed gateway settings set-buyer --prefer-free off` and `antseed gateway routing set --merge --sort trust` | offer a stronger model from Step 5's list: larger, with reasoning, and show its price with `antseed gateway routing preview --model <id>` |
| Speed | `antseed gateway settings set-buyer --prefer-free off` and `antseed gateway routing set --merge --sort latency` | keep the current model |
| Not sure | `antseed gateway settings set-buyer --prefer-free off` (the default `balanced` ranking) | keep the current model |

`--merge` keeps any other routing rules already set. Quality comes mostly from the model; the ranking only chooses among the providers of that model, so say that when the user asks for quality. If they change model, update the tools from Step 6 (for Codex: `antseed gateway preset update coder --model <id>`).

Offer a spending limit for the key, with an amount the user chooses: `antseed gateway key limits <keyId> --monthly-limit <usd>` (also `--daily-limit`, `--weekly-limit`, `--total-limit`; `none` removes one).

If the user wanted videos, now is the time: the `antseed-videos` skill quotes every price and asks before it pays.

## Without a gateway (local buyer proxy only)

For a single local tool with no keys, budgets or console, run just the buyer:

```bash
npm install -g @antseed/cli@latest --allow-scripts=@antseed/node,better-sqlite3,node-datachannel
antseed buyer start             # OpenAI/Anthropic API at http://localhost:8377, no API key
antseed buyer deposit           # paid models only: funding address + QR for USDC on Base
antseed claude --model deepseek-v4-flash
```

For free text models only, start the buyer with its token price caps at zero, so it never routes a text request to a paid seller: `antseed buyer start --max-input-usd-per-million 0 --max-output-usd-per-million 0`. These caps don't cover image models.

The wrappers `antseed claude | codex | opencode` work against it unchanged. Full guide: https://antseed.com/docs/api.

## Safety and Output Rules

- Show an API key secret to the user once, in the Step 6 handoff, and write it only into the tool configs they asked for and `~/.antseed/first-key.secret`. Never log it or repeat it. Never print wallet private keys, `identity.key`, `ANTSEED_IDENTITY_HEX`, `ANTSEED_PASSPHRASE`, `/etc/antseed/wallet.env` or config files that hold them; refer to them by path.
- Never open a setup, recovery or invite link yourself, and never register a passkey or wallet sign-in for the user.
- Do not expose ports 8379 or 8377 beyond loopback: no `--host 0.0.0.0`, port forwards or ad-hoc reverse proxies. For remote access use the server installer with `--domain`, a Cloudflare tunnel or an SSH forward.
- Never send funds, never suggest funding amounts or spending limits, and never send USDC anywhere except a workspace address shown by the console or the CLI, on Base only.
- Never make a paid request before the user has funded and chosen to: until then use free models only. After funding, a single paid image or video still needs the user's yes.
- Do not construct `<peerId>@<model>` unless the user asks to pin a provider.
- Never quote network numbers (models, providers, prices) from memory: read them from `/v1/models` each time.
- Long-running commands (`curl … | bash`, `npm install -g`, `antseed gateway start`) need a long timeout or a background process. Keep the gateway running after setup.

## Verification checklist

- [ ] `antseed --version` prints a version, and `curl -s $BASE/console/api/auth/config` answers
- [ ] A free model answered in chat, and `antseed gateway logs --limit 1` shows it with cost $0
- [ ] The user has the base URL, the key and a model (on a phone, the commands to type instead), and saw what the network offers
- [ ] Each tool the user picked answers a prompt through the gateway
- [ ] If the user funded: the balance shows, the routing preference is set, and a paid model answers

## Troubleshooting

- **`401 invalid_api_key` / `key_revoked` / `key_expired`**: wrong, revoked or expired key, or the wrong base URL. Check the `Authorization: Bearer` header; create a new key with `antseed gateway key create`.
- **`402 antseed_buyer_fault` / `insufficient_deposits`** ("You are out of Antseed credits"): the request went to a paid seller and the wallet has no funds. Without funds, use a model with a free seller (Step 4) and check free first is on (`antseed gateway settings show`); otherwise this is the moment for Step 7.
- **`429 free_tier_exhausted`**: a free seller's rate limit, or a model that is free only to stakers (`…-free-for-stakers`). Wait, or use another free model.
- **`502 model_not_found`** ("No policy-allowed peer currently serves model …"): no seller your routing policy allows serves the model. Right after `antseed gateway start` the buyer is still discovering sellers; wait a minute and retry.
- **`503` with `Retry-After`**: the buyer has not found that model yet. Retry after the given seconds.
- **`402 spend_limit_reached`**: a key, member or workspace budget ran out; `error.limit` says which and `resets_at`. Wait, or raise it.
- **`403 model_not_allowed`**: a routing policy allows only certain models. Use an allowed model; `antseed gateway routing show` shows the policy.
- **`502 buyer_unavailable` / `503 spend_tracking_unavailable`**: the buyer isn't running or doesn't match the gateway. Run both from `antseed gateway start` with the same `--data-dir`.
- **No "Sign in with a passkey" button / passkey refused**: the console is open on an IP, plain HTTP or a different hostname than the passkey's. Open it at `http://localhost:8379` or its HTTPS domain, or sign in with a wallet.
- **"This link is not valid"**: the setup link was used, expired or replaced. Run `antseed gateway console-link` again.
- **"Identity at … is encrypted"**: run CLI commands on the server as `sudo antseed …`.
- **Connection refused on 8379**: the gateway isn't running (it stops when the computer restarts, unless it was installed as a service), or runs on another `--port`. Start it with `antseed gateway start` in the background, or for good with `antseed gateway service install`.
- **`Could not locate the bindings file`**: npm 12 skipped the CLI's native modules. Reinstall with the `npm install` line in Step 1.
- **Slow first request**: the first request discovers and connects to a provider (5–10s); later ones reuse the connection.

More: https://antseed.com/docs/gateway/troubleshooting.

## References

- Quickstart: https://antseed.com/docs/quickstart
- The gateway: https://antseed.com/docs/gateway
- Models and providers: https://antseed.com/docs/gateway/models
- Calling the API: https://antseed.com/docs/gateway/api
- Funding: https://antseed.com/docs/gateway/funding
- Gateway on a server: https://antseed.com/docs/gateway/server
- Videos: https://antseed.com/docs/videos
- Local buyer proxy API: https://antseed.com/docs/api
- Agents: https://antseed.com/docs/agents
