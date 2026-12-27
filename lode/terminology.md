# Terminology

- **Session**: one Devin conversation/run, including child sessions.
- **Session insights**: the Devin API projection with message counts, classification, and session metadata.
- **Spend**: dollar cost of usage. This is distinct from ACUs and is not currently exposed for this workspace through the public API.
- **Cache**: the latest server-side JSON snapshot of sessions and organization members.
- **Refresh**: a backend fetch that replaces the cache with current Devin API data.
- **Token usage**: Analytics v2 token counts for a session, including uncached input, cache-read, cache-write, and output tokens. Missing token usage means unavailable or unmatched, never zero.
