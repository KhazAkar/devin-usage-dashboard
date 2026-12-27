# Summary

Devin Usage Dashboard is a small organization-internal web app for inspecting Devin session activity. It proxies public Devin v3 API calls through a Node backend, caches session-insights snapshots outside the repository, renders operational analytics in a browser, and exports filtered rows as CSV.

The workspace is dollar-billed, but the public API available to it does not expose per-session dollar spend. The app therefore treats spend as unavailable instead of interpreting zero ACUs as real cost. When `DEVIN_ANALYTICS_API_KEY` is configured, it optionally merges per-session token totals from Devin Analytics v2; without that credential or token-billed access the app remains usable and displays empty token cells.
