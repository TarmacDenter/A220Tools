# A220Tools

An envelope checker for calculating the safe wind angles for engine start, and a quick reference tower-wind checker for takeoff and landing.

## Safety disclaimer

This is not an official Airbus or airline application. Always verify all wind/performance information against approved operational sources (ATIS/AWOS, METAR, and company procedures).

## What it does

- Fetches live METAR by ICAO and parses wind conditions.
- Retrieves airport magnetic declination and converts TRUE winds to MAGNETIC.
- Computes safe/unsafe heading sectors against the A220 engine-start tailwind limit.
- Supports manual entry modes for ATIS (MAG) and METAR/AeroData (TRUE).
- Shows assumptions and source transparency so pilots can cross-check quickly.
- Locates the nearest airport via browser geolocation and auto-populates the ICAO input.
- Installs as an app. It opens from its saved copy, works offline with manual entry, and shows a note when a new version is ready.
- Enumerates available runways and their magnetic headings for takeoff/landing calculations.

## Why?

Wind information can change during descent and approach, while existing references often require repeated manual checks or mental conversions. A220Tools starts with the applicable wind limitations and works backward:

- For engine start, it identifies headings that remain within the tailwind envelope.
- For takeoff and landing, it combines the runway heading with crosswind and tailwind limits to show the maximum allowable wind speed at nearby directions.

The result is a concise, single-glance reference for cross-checking changing wind conditions. It is intended to support—not replace—approved operational sources and procedures.

## Tech stack

- Nuxt 4 (Vue 3 + TypeScript, SSR enabled)
- Vitest + Vue Test Utils
- Playwright

## Quick start

```sh
npm install
npm run dev
```

Open the local URL shown by Nuxt (normally `http://localhost:3000`).

## Scripts

- `npm run dev`: Start the Nuxt development server.
- `npm run build`: Build the SSR app with Nitro output.
- `npm run preview`: Serve the production Nuxt build locally.
- `npm run type-check`: Run Nuxt type-checking.
- `npm run test:unit`: Run Vitest unit tests.
- `npm run test:e2e`: Run Playwright end-to-end tests.
- `npm run lint`: Run lint auto-fixes (`oxlint` + `eslint`).
- `npm run lint:check`: Check lint rules without changing files.

## Testing notes

Install Playwright browsers once before first e2e run:

```sh
npx playwright install
```

Useful e2e variants:

```sh
npm run test:e2e -- --project=chromium
npm run test:e2e -- e2e/vue.spec.ts
npm run test:e2e -- --debug
```

## Deployment (Railway)

Railway service configuration is managed as code in `.railway/railway.ts` (Railway Infrastructure as Code, which replaced the deprecated `railway.toml`). `.nvmrc` declares the Node version and `package.json`'s `packageManager` field pins npm.

### Railway runtime details

- Builder: Railpack
- Build command: `npm run build`
- Runtime command: `node .output/server/index.mjs`
- Health check path: `/`
- Restart policy: on failure, max 10 retries

### Changing Railway configuration

Railway never reads `.railway/` during deploys; changes apply only via the CLI:

```sh
railway config plan    # review the diff against live state
railway config apply   # apply it
```

Edge rules that block scanner traffic are configured in the dashboard; see [docs/railway-edge-rules.md](docs/railway-edge-rules.md).

### Deploy steps

1. Deploy from `master` (or your selected release branch).
2. For custom domains, set `NUXT_PUBLIC_APP_BASE_URL` as needed.

Nuxt/Nitro generates the production server bundle in `.output/` during `npm run build`, which Railway starts via the configured start command.

## Branch strategy

- `master`: main working branch; all day-to-day development lands here and merges trigger deployment.
- Feature branches: branch from `master`, then merge back into `master` via PR.
- Keep feature branches short-lived to minimize drift and merge conflicts.
- No long-lived `dev` branch; `master` is always the trunk.
