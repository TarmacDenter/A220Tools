# Runbook

Operational runbook for local development, testing, and troubleshooting in `A220Tools`.

## Purpose

Use this document to execute common workflows quickly and consistently, especially when onboarding or handing off work.

## Prerequisites

- Node.js version compatible with `package.json` engines:
  - `^20.19.0` or `>=22.12.0`
- `npm` installed
- Repository dependencies installed:

```sh
npm install
```

## Daily workflow

1. Pull latest branch state.
2. Install dependencies if lockfile changed.
3. Run targeted tests while developing.
4. Run repo checks before handoff/commit.

## Common commands

### Start development server

```sh
npm run dev
```

Default URL is typically `http://localhost:3000`.

### Build production bundle

```sh
npm run build
```

This runs the Nuxt production build.

### Preview production build

```sh
npm run preview
```

### Unit tests

Run all unit tests:

```sh
npm run test:unit
```

Run a specific test file:

```sh
npm run test:unit -- __tests__/App.spec.ts
```

### End-to-end tests

Install Playwright browsers once per machine/user:

```sh
npx playwright install
```

Run all e2e tests:

```sh
npm run test:e2e
```

Run a specific e2e file:

```sh
npm run test:e2e -- e2e/vue.spec.ts
```

Run only Chromium:

```sh
npm run test:e2e -- --project=chromium
```

### Lint

```sh
npm run lint
```

This runs both `oxlint` and `eslint` with auto-fix enabled.

## Pre-handoff / pre-PR checks

Run at minimum:

```sh
npm run test:unit
npm run lint
```

If UI behavior changed, also run:

```sh
npm run test:e2e -- e2e/vue.spec.ts
```

## Troubleshooting

### Playwright fails with "Executable doesn't exist"

Symptom:

- Errors referencing missing browser binaries under `~/.cache/ms-playwright/...`

Fix:

```sh
npx playwright install
```

Then re-run `npm run test:e2e`.

### Playwright cannot start web server

Symptom:

- `Process from config.webServer was not able to start`

Checks:

1. Confirm no conflicting process on expected port (`3000` locally and on CI).
2. Confirm `npm run dev` (or `npm run preview` on CI) starts cleanly.
3. In sandboxed environments, port binding may be restricted; run with appropriate permissions.

### API/data fetch errors in app UI

Symptom:

- METAR/airport panels show fetch failures.

Checks:

1. Verify network availability in runtime environment.
2. Validate ICAO input format.
3. Use manual mode to continue verification flow when remote data is unavailable.

Refresh behavior:

- Same-airport refreshes (5-minute auto-refresh, re-clicking Check METAR, location for the same airport) keep the current readout, runway selection, and manual heading on screen. The freshness line shows "Refreshing…" while in flight.
- If a refresh fails, the last successful METAR stays on screen with a "METAR refresh failed" warning, and auto-refresh keeps retrying. The issued/fetched times show how old the data is.
- A different airport clears all conditions and the runway setup before loading.
- Only the latest request may update the screen; slower earlier responses are ignored.

## Safety-critical behavior checks

After touching wind logic, confirm:

1. TRUE-to-magnetic conversion still reflects declination source.
2. ATIS (MAG) mode still applies no declination correction.
3. Zero-declination fallback warning still appears when airport declination is unavailable.
4. Pilot disclaimer remains visible on initial page load.
5. A background refresh does not hide the readout, reset the runway heading, or scroll the page.

## App updates

The installed app opens `/` from its saved copy, then checks for a new version in the background.

- The build gives `sw.js` a version made from the content of the public files. A rebuild with no changes to those files does not count as a new version.
- The app checks on launch, when it becomes visible and when it comes back online. The last two run at most once a minute.
- The footer shows the build that served the page (eight characters of the Railway or GitHub commit, otherwise the build timestamp). A deploy that changes no public files is not an update, so a saved copy keeps showing its earlier build.
- **Check for updates** bypasses the automatic throttle. It never reloads the page.
- The first launch records the service worker version in local storage. When a page opens under a different version, including after a rollback, it shows **App updated successfully** for eight seconds. An update that is still waiting does not count. Blocked storage suppresses the confirmation.
- When all the new files are saved, a note stays at the top of the page until the pilot taps **Update**. Updating reloads the page and clears the entries.
- If the pilot ignores the note, the new version loads the next time they open the app after closing every window.

When you change the app:

- **Keep the API working with older app versions.** Saved copies stay in use after a release, so an older page can call the new server.
- **Keep API requests out of the service worker.** Nitro caches METARs for 60 seconds without stale reuse and airport records (including runways) for seven days. A failed refresh keeps the displayed observation and its original fetch time with a warning. Offline mode requires manual wind entry.
- **Don't rely on a release to correct a limit at once.** Pilots keep the old calculations until they update.
- **Test updates with `npm run build` and `npm run preview`.** The development server removes the service worker.

## Deployment notes

- GitHub Pages deployment is defined in `.github/workflows/deploy.yml`.
- Deployment publishes `dist/` to `gh-pages`.
- Ensure build succeeds locally before expecting CI deploy success.
