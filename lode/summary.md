# Summary

Devin Usage Dashboard is a small organization-internal web app for inspecting Devin session activity. It proxies public Devin v3 API calls through a Node backend, caches session-insights snapshots outside the repository, renders operational analytics in a browser, and exports filtered rows as CSV.

The workspace is dollar-billed, but the public API available to it does not expose per-session dollar spend. The app therefore treats spend as unavailable instead of interpreting zero ACUs as real cost.
