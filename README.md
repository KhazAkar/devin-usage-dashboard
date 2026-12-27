# Devin Usage Dashboard

Self-deployable Devin App for inspecting session usage in a Devin workspace or organization. It provides a filterable session inventory, activity metrics, daily trends, breakdowns, pull-request links, CSV export, and optional per-session token totals when Analytics v2 is available.

The app uses a small Node.js backend as a server-side API proxy. API keys are never sent to browser clients.

## What it shows

- Session title, status, origin, category, mode, creator or service user, timestamps, tags, and parent/child relationships
- User/Devin message counts and pull-request links
- Overview totals, daily activity, breakdowns, filtering, sorting, pagination, and CSV export
- Optional token totals: uncached input, cache-read, cache-write, output, and total tokens

## Data limitations

Devin does not expose the same usage fields to every plan:

- Per-session dollar spend may be unavailable through the public API. In that case the dashboard says so explicitly.
- Zero ACUs can be a billing-model artifact and must not be interpreted as free usage.
- Per-session token rows require Analytics v2 access and may be unavailable for non-Enterprise or non-token-billed workspaces.
- Missing token values mean unavailable or unmatched data, never zero usage.

## Requirements

- Node.js 22 or newer; Node.js 24 is recommended
- npm
- A Devin credential that can read organization session insights
- Your Devin organization ID (`org-...`)

No runtime npm dependencies are required.

## Configuration

Required server-side environment variables:

| Variable | Purpose |
| --- | --- |
| `DEVIN_API_KEY` | Devin personal access token or service-user API key used by the backend |
| `DEVIN_ORG_ID` | Devin organization ID, for example `org-...` |

Optional:

| Variable | Purpose |
| --- | --- |
| `DEVIN_ANALYTICS_API_KEY` | Service-user key for Analytics v2 token totals |
| `DEVIN_CACHE_FILE` | JSON cache path; defaults to `~/.devin-usage-dashboard-cache.json` |
| `PORT` | HTTP port; defaults to `3000` |

You can discover the organization ID for a credential with:

```sh
curl -fsS https://api.devin.ai/v3/self \
  -H "Authorization: Bearer $DEVIN_API_KEY"
```

For Analytics v2, create a service-user key with the applicable analytics permission. If Analytics returns `401 analytics access not available for this team`, the workspace does not currently have team-level Analytics API availability; the dashboard still works without token totals.

## Run locally or on a server

```sh
git clone https://gitlab.com/r3xxar/devin-usage-dashboard.git
cd devin-usage-dashboard
npm ci

export DEVIN_API_KEY='...'
export DEVIN_ORG_ID='org-...'
# Optional:
# export DEVIN_ANALYTICS_API_KEY='...'
# export DEVIN_CACHE_FILE="$HOME/.devin-usage-dashboard-cache.json"

npm test
npm run check
PORT=3000 npm start
```

Open `http://localhost:3000` on that machine.

Do not write real secrets to shell history, committed files, or the repository. If your process manager uses an environment file, keep it outside the repository and prefer your secret manager or Devin session secrets.

## Deploy as a Devin App

Store `DEVIN_API_KEY` and `DEVIN_ORG_ID` as Devin session or organization secrets, optionally with `DEVIN_ANALYTICS_API_KEY`, then start a Devin session with this prompt:

```text
Clone https://gitlab.com/r3xxar/devin-usage-dashboard, follow its README, use my DEVIN_API_KEY and DEVIN_ORG_ID secrets, run npm ci, npm test, and npm run check, start the production server with PORT=3000 npm start, and deploy it as a Devin App named devin-usage-dashboard using the serving-devin-apps skill. Do not print, commit, or expose any secrets.
```

Devin Apps are served through Devin's authenticating proxy. The App remains available while its managing Devin session exists; archiving or ending that session takes the App offline until the session is restored or the App is redeployed.

## Security and sharing warning

The backend does not expose API keys to browsers, but anyone allowed to open the deployed App can see the workspace metadata shown by the dashboard, trigger refreshes, and export CSV. That can include session titles, tags, users, service users, timestamps, and pull-request links. Configure Devin App sharing carefully; this project does not add a second per-user authorization layer.

## Development

```sh
npm test       # executable specifications
npm run check  # syntax checks
npm start      # production server
```

Project memory and architectural decisions live in [`lode/`](lode/lode-map.md). Read [`AGENTS.md`](AGENTS.md) before changing the project.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
