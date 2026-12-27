# Practices

## Necessary and opt-in tooling

Necessary: Node.js 24+, npm, git. No npm runtime dependencies are required. Optional: `lodectl` for deeper lode checks.

## First setup

```sh
npm ci
```

No package installation is currently required beyond lockfile metadata; `npm ci` verifies the reproducible operator path.

## Running

Operator-facing setup and Devin App deployment instructions live in `README.md`.

```sh
DEVIN_API_KEY=... DEVIN_ORG_ID=org-... PORT=3000 npm start
```

`DEVIN_CACHE_FILE` may point to a persistent JSON cache path. In production it must be outside the repository.

## Testing

```sh
npm test
npm run check
```
