# Quirks and gotchas

- This workspace is dollar-billed, but public v3 session-insights responses contain `acus_consumed: 0` even for substantial sessions. Zero ACUs must not be displayed as zero cost.
- The public v3 API does not expose per-session dollar spend for this workspace. Enterprise consumption endpoints return 403 for this account.
- Service users cannot currently be resolved through the non-Enterprise public member API. The dashboard displays service-user identifiers or API-provided bot names.
- Session-insights data is eventually consistent. Use **Refresh data** for a newer snapshot.
- Analytics v2 token rows require a service-user key with **Use Local Analytics API** and appear only for teams with granular token billing (`DOLLARS`). A personal access token may return `401 analytics access not available for this team`.
- Analytics v2 distinguishes credential authorization from workspace enablement: a short-lived `org_member` probe returned `401 insufficient permissions`, while the `SessionAPI` credential returned `401 analytics access not available for this team`. In this workspace the second error therefore indicates missing team-level Analytics API availability/entitlement, not merely a missing service-user role.
- Programmatic organization service-user provisioning cannot delegate `org_admin` because owner and service-user-management permissions cannot be granted through the beta provisioning API. A short-lived `org_member` probe can be created, but non-Enterprise accounts have no public delete endpoint for it; use a short TTL.
- Analytics examples use hyphenated session UUIDs while Devin Cloud session IDs are commonly unhyphenated. IDs are normalized by case-folding, removing `devin-`, and removing hyphens; unmatched rows are ignored rather than treated as zero usage.
