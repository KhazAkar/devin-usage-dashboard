# Summary

Devin Usage Dashboard is a small self-deployable web app for inspecting Devin session activity in the operator's workspace or organization. It proxies public Devin v3 API calls through a Node backend, caches session-insights snapshots outside the repository, renders operational analytics in a browser, and exports filtered rows as CSV.

Some workspaces are dollar-billed, and the public API available to them may not expose per-session dollar spend. The app therefore treats spend as unavailable instead of interpreting zero ACUs as real cost. When `DEVIN_ANALYTICS_API_KEY` is configured, it optionally merges per-session token totals from Devin Analytics v2; without that credential or token-billed access the app remains usable and displays empty token cells.
