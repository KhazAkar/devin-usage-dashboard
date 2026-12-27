# System architecture

```mermaid
flowchart LR
  UI[public/ browser client] --> API[server.js HTTP API]
  API --> Aggregate[lib/aggregate.js]
  API --> Devin[lib/devin-api.js]
  API --> Analytics[lib/analytics-api.js]
  Devin --> DevinCloud[api.devin.ai v3]
  Analytics --> AnalyticsCloud[Devin Analytics v2]
  API --> CacheFile[JSON cache outside repo]
```

`server.js` owns routing, static files, refresh, filtering, and CSV export. `lib/devin-api.js` owns Devin API access and normalization. `lib/analytics-api.js` owns optional Analytics v2 access and token normalization. `lib/aggregate.js` owns pure filtering and aggregation logic. The browser client owns presentation and local UI state.
