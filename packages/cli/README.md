# @bloque/cli

Use Bloque from your AI agent. One command to set up, then just ask.

## Get Started

```bash
npx @bloque/cli setup
```

That's it. The wizard logs you in, finds your AI agents, and configures everything. Restart your agent and you're ready.

## What You Can Ask Your Agent

Once set up, talk to your agent like you would a financial assistant:

- **"Create a card for food expenses, load it with $200"**
- **"I need a one-time $25 card for this website"**
- **"Assign my card ending in 4532 to amazon.com"**
- **"Which card should I use for netflix.com?"**
- **"Show me my balances"**
- **"Top up my account with 100,000 COP from my bank"**
- **"Freeze my card"**
- **"What transactions happened this week?"**

Your agent handles the rest — creating accounts, issuing cards, moving money, and reporting back.

## How It Works

The CLI installs an [MCP server](https://modelcontextprotocol.io/) that gives your AI agent access to 54 financial tools. When you ask your agent to create a card, it calls `create_card` behind the scenes — you never need to learn the tool names.

Every card is a **crypto card**: it automatically gets a virtual account (holds the balance) and a Polygon address (receives USDC). You can top up via crypto, PSE bank transfer, or internal transfer.

## Supported Agents

| Agent | Platforms | Auto-Setup |
|-------|-----------|------------|
| Cursor | macOS, Linux, Windows | Yes |
| Claude Desktop | macOS, Linux, Windows | Yes |
| Claude Code | macOS, Linux, Windows | Yes |
| Antigravity (Google) | macOS, Linux, Windows | Yes |
| Windsurf | macOS, Linux, Windows | Yes |
| VS Code (Copilot) | macOS, Linux, Windows | Yes |
| Zed | macOS, Linux | Yes |
| JetBrains (AI Assistant) | macOS, Linux, Windows | Manual |

## Commands

| Command | What it does |
|---------|-------------|
| `bloque setup` | Wizard: log in + install MCP in your agents |
| `bloque login` | Log in via WhatsApp/Email OTP or API key |
| `bloque logout` | Clear your local session |
| `bloque whoami` | Show who you're logged in as |
| `bloque mcp` | Start the MCP server (stdio) |
| `bloque mcp --http` | Start the MCP server over HTTP |

### Options

**`bloque setup`** — `--jwt <token>` to skip OTP, `--sandbox` for sandbox environment.

**`bloque login`** — `--api-key <key> --origin <origin> --alias <alias>` for backend auth, `--sandbox` for sandbox.

**`bloque mcp`** — `--http` for HTTP transport, `--port <port>` to set port (default 3100).

## Download Binary (No Node.js Required)

If you don't have Node.js installed, download a standalone binary from [GitHub Releases](https://github.com/bloque-app/sdk/releases):

| Platform | `PLATFORM` | File |
|----------|------------|------|
| macOS (Apple Silicon) | `darwin-arm64` | `bloque-<version>-darwin-arm64.tar.gz` |
| macOS (Intel) | `darwin-x64` | `bloque-<version>-darwin-x64.tar.gz` |
| Linux (x86_64) | `linux-x64` | `bloque-<version>-linux-x64.tar.gz` |
| Linux (ARM) | `linux-arm64` | `bloque-<version>-linux-arm64.tar.gz` |
| Linux, musl (x86_64) | `linux-x64-musl` | `bloque-<version>-linux-x64-musl.tar.gz` |
| Linux, musl (ARM) | `linux-arm64-musl` | `bloque-<version>-linux-arm64-musl.tar.gz` |
| Windows (x64) | `windows-x64` | `bloque-<version>-windows-x64.zip` |

The releases are tagged `cli-v<version>`. `checksums.txt` in each one has the SHA-256 of every file.

**macOS / Linux:**

```bash
# Set the version you want and your platform
VERSION=x.y.z
PLATFORM=darwin-arm64

# Download and unpack
curl -fsSL "https://github.com/bloque-app/sdk/releases/download/cli-v$VERSION/bloque-$VERSION-$PLATFORM.tar.gz" | tar -xz

# Move to PATH
sudo mv "bin/bloque-$PLATFORM" /usr/local/bin/bloque

# Run setup
bloque setup
```

> **macOS Gatekeeper:** If macOS blocks the binary, run:
> `xattr -d com.apple.quarantine /usr/local/bin/bloque`

**Windows:**

Download `bloque-<version>-windows-x64.zip` from the release page, unzip it, rename `bloque-windows-x64.exe` to `bloque.exe`, and add its directory to your `PATH`.

When running via the binary, `bloque setup` automatically configures your agents to use the binary path instead of `npx`.

## Manual Setup

If you'd rather configure manually:

1. Log in:

```bash
npx @bloque/cli login
```

2. Add the config for your agent:

**Cursor, Claude Desktop, Antigravity, Windsurf** — add to the agent's MCP config file:

```json
{
  "mcpServers": {
    "bloque": {
      "command": "npx",
      "args": ["-y", "@bloque/cli", "mcp"]
    }
  }
}
```

**Claude Code** — run:

```bash
claude mcp add bloque -- npx -y @bloque/cli mcp
```

**VS Code (Copilot)** — add to `.vscode/mcp.json` or user-level MCP config:

```json
{
  "servers": {
    "bloque": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@bloque/cli", "mcp"]
    }
  }
}
```

**Zed** — add to `~/.config/zed/settings.json`:

```json
{
  "context_servers": {
    "bloque": {
      "source": "custom",
      "command": "npx",
      "args": ["-y", "@bloque/cli", "mcp"]
    }
  }
}
```

**JetBrains (AI Assistant)** — open Settings > Tools > AI Assistant > Model Context Protocol (MCP), click Add, select STDIO, and paste:

```json
{
  "mcpServers": {
    "bloque": {
      "command": "npx",
      "args": ["-y", "@bloque/cli", "mcp"]
    }
  }
}
```

3. Restart your agent.

## Repeating a Call

Every tool that moves money or creates something billable (transfers, swap orders, funding, new cards, accounts and BRE-B keys) requires an `idempotencyKey`: 8 to 100 letters, digits, `.`, `_`, `:` or `-`.

- A **new operation** takes a new value, for example a UUID.
- A **retry** of the same operation, after an error, a lost answer or a restart, takes the same value and the same inputs.
- The same value with another amount, asset, destination or tool is refused on your machine and nothing is sent.
- A retry of something that returned a result does not send it again. A transfer returns the same result. An order returns a saved summary (order id, status, amounts, the rate and the checkout link, where the first answer had them), and says so. A card, account or key is read again. Card settings a tool already applied are not applied again, so later changes stay.
- If no result came back, whether the answer was lost or the call ended in an error, it is sent again only during the first 50 minutes; an order is sent with the quote of the first attempt. After that the tool stops. The exception is a first try answered with a request for passkey approval: nothing ran, so it can be repeated at any time.
- After the tool stops, look before you use a new value: `list_account_movements` for a transfer, `list_cards` or `list_accounts` for a card, account or BRE-B key, `get_account` for card settings.
- An order may exist: check `list_orders`, which shows the 50 newest (an unpaid order does not show in the account movements) and ask the account's owner before creating another one. Never pay two checkout links. For a payout, also check the pending balance with `get_balance`.
- A retried order or creation answered with a conflict (409) may exist already: look in the same way first. The same goes for an order whose retry fails because its quote expired (`E_RATE_EXPIRED`).
- Tools with several steps derive one key per step (`<key>:account`, `<key>:polygon`, `<key>:card`, `<key>:fund`). Card settings are applied before funding. If a step fails after something was created, the error names what was created, says which step failed and how to go on: repeat with the same value, or use the tools it names. Funding by hand takes `<key>:fund`, so the tool does not send it again. Do not repeat the tool with a new value. Something whose creation returned no result cannot be named: list your cards and accounts to find it.
- A new card is funded only while it is active; otherwise the answer says why and how to fund it by hand with `<key>:fund` (`notFunded`), and whether an approval for the funding is still open. A repeat after the funding succeeded returns the card with its current status and sends nothing. If the card could not be created, the error says that repeating will not help.

To do this the CLI keeps small files in `~/.bloque/operations`, readable only by you. For each key they hold a fingerprint of the request, the tool and the quote used (for a BRE-B payout, also the id of the key resolution); for each step sent, when it was sent and its result: a transfer's queue id, status and message, an order's summary as above, or the identifier of what was created or set up. They do not hold the names, ID numbers or account numbers you give. If the CLI cannot write them, it sends nothing.

`bloque payout create` is keyed by its `--payout-ref`: one withdrawal per reference.

## Operation Approvals

Some operations that move money need the account owner to approve them with their passkey before they run: transfers, batch transfers, funding a card or account, and swap orders (PSE top-ups, bank cash-outs, BRE-B payouts). When that happens the tool does not fail. It returns the approval request instead:

```json
{
  "status": "approval_required",
  "approvalId": "apr_…",
  "operation": "Transfer 100 USD from did:bloque:… to did:bloque:…",
  "approvalUrl": "https://…",
  "expiresAt": "2026-10-15T15:04:05.000Z",
  "summary": { "operation": "accounts.transfer", "fields": { "amount": "100000000" } },
  "nextStep": "Nothing has moved yet. Share approvalUrl with the account owner…"
}
```

Nothing has moved at this point. Your agent shares `approvalUrl` with you, and you open it and approve with your passkey. The agent then calls `check_approval` with the `approvalId`: it waits up to 45 seconds for your approval and, once you approve, runs the exact same operation and returns `"status": "completed"` with its result. If you have not approved yet it returns `approval_required` again, and the agent can check again until `expiresAt`.

- **Agents that show tool progress** (they send an MCP progress token) get the link as a progress message, and the tool itself waits up to 45 seconds, so a quick approval finishes in the same call.
- **`approval_expired`**: no approval arrived before `expiresAt`. Nothing moved; ask again to get a new link.
- **`approval_rejected`**: the approval was refused, for example because the passkey is not registered for approvals. Nothing moved.
- **`in_progress`**: you approved and the operation is being sent. Checking again returns its result. `check_approval` never sends an approved operation twice: a check while it is in flight waits for it, and a check after it finished returns the same result.
- **`failed`**: the approved operation was sent but returned an error, or its reply was lost, so it may or may not have moved money. The agent checks the account's movements before trying again.
- **Workflows that create something and then fund it** (`create_card`, `create_disposable_card`, `create_account`, `add_spending_category`) still create it; the funding step comes back in `fundingApproval`, to finish with `check_approval`. If that approval expires or is rejected, only the funding step is repeated (`fund_card` or `transfer` on what was already created), never the whole workflow.
- **`check_approval` without an `approvalId`** lists the approvals still pending. They live in the running `bloque mcp` process: restarting it drops them. Finished operations are kept for a while (at least 15 minutes, at most an hour) so a repeated check still gets their result. When the process no longer knows an approval (`approval_not_found`), the agent checks the account's movements before asking again, and never repeats a payment blindly.

The approval link carries a one-time token. Share it only with the account owner: they open it and approve with their own passkey. Agents are told never to open, approve or complete it on the owner's behalf.

## Tools Reference

<details>
<summary>Workflows — 15 high-level tools (click to expand)</summary>

| Tool | What it does |
|------|-------------|
| `get_profile` | Your identity and KYC status |
| `verify_identity` | Start or check KYC verification |
| `create_account` | Create a pocket + Polygon address |
| `create_card` | Full card setup with optional spending restrictions, website binding, and funding |
| `create_disposable_card` | One-time card with exact funded amount and optional website binding |
| `fund_card` | Top up a card |
| `resolve_card_for_website` | Find which card(s) to use for a given website |
| `assign_card_to_website` | Associate a card with one or more website domains |
| `topup_via_pse` | Load COP via PSE bank transfer |
| `cashout_to_bank` | Cash out USD to a Colombian bank |
| `send_to_breb_key` | Send COP to a BRE-B key |
| `configure_spending_rules` | Route transactions to different accounts by merchant type |
| `add_spending_category` | Add a spending category to a card |
| `wallet_overview` | All accounts, balances, and recent transactions |
| `card_summary` | Everything about a specific card |

</details>

<details>
<summary>Primitives — 39 low-level tools (click to expand)</summary>

| Domain | Tools |
|--------|-------|
| Accounts | `list_accounts`, `get_account`, `get_balance`, `get_all_balances` |
| Virtual | `create_virtual_account`, `list_virtual_accounts` |
| Cards | `create_raw_card`, `list_cards`, `freeze_card`, `activate_card`, `disable_card`, `update_card_metadata`, `rename_card` |
| Polygon | `create_polygon_account`, `list_polygon_accounts` |
| US Bank | `get_us_tos_link`, `create_us_account`, `list_us_accounts` |
| BRE-B | `create_breb_key`, `resolve_breb_key`, `decode_breb_qr`, `suspend_breb_key`, `activate_breb_key`, `delete_breb_key` |
| API keys | `list_api_keys`, `get_api_key`, `revoke_api_key`, `rotate_api_key` |
| Transfers | `transfer`, `batch_transfer` |
| History | `list_transactions`, `list_account_movements` |
| Swap | `find_rates`, `list_pse_banks`, `list_orders`, `create_pse_order`, `create_bank_transfer_order`, `create_breb_order` |
| Approvals | `check_approval` |

</details>

<details>
<summary>Spending categories (click to expand)</summary>

Restrict cards with friendly names — no need to memorize MCC codes:

| Category | Examples |
|----------|---------|
| `food` | Grocery, restaurants, fast food |
| `transport` | Taxis, rideshare, gas, transit |
| `ads` | Advertising, SaaS |
| `entertainment` | Movies, streaming, events |
| `health` | Pharmacies, doctors, dentists |
| `shopping` | Department stores, clothing |
| `travel` | Airlines, hotels |
| `subscriptions` | Digital goods, streaming, games |

</details>

## Requirements

- **Via npm:** Node.js 22+ or Bun 1+
- **Via binary:** No runtime needed — download from [GitHub Releases](https://github.com/bloque-app/sdk/releases)
- A [Bloque](https://www.bloque.app) account

## License

MIT
