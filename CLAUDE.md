## Development Commands

```bash
npm install              # Install dependencies
cp .env.example .env     # Copy environment configuration (edit with your values)
npm run dev              # Start development server
npm run build            # Build for production
npm run preview          # Preview production build

# Testing
npx vitest run           # Run tests once
npm run test             # Run tests in watch mode
npm run test:coverage    # Run tests with coverage report
npm run test:ui          # Run tests with Vitest UI
npm run test:components  # Run only component tests (src/components)
npm run test:e2e         # Run browser tests (first time: npx playwright install chromium)

# Code quality
npm run lint             # Check formatting and linting
npm run format           # Format code with Prettier
npm run prepush          # Full check: format, lint, and test
```

## Path Aliases

Configured in `svelte.config.js` for cleaner imports:

- `$components` → `./src/components`
- `$lib` → `./src/lib`
- `$stores` → `./src/stores`
- `$config` → `./src/config`
- `$images` → `./src/assets/images`
- `$src` → `./src`

## Architecture

### TypeScript

Write new files in TypeScript, tests included. ESLint rejects any new `.js` file under `src/` and any Svelte component whose `<script>` lacks `lang="ts"`. Modules that use runes are `.svelte.ts`. Existing JavaScript files predate the rule and opt out with a comment at the top (`/* eslint-disable no-restricted-syntax */` in .js files, `<!-- eslint-disable svelte/block-lang -->` in components). Don't copy it into new files, but do delete it when converting a file to TypeScript.

### Svelte 5 Runes

This project uses Svelte 5 with runes (`$state`, `$derived`, `$effect`, `$props`) and snippets. All components use modern Svelte 5 syntax.

### Key Directories

- `src/components/` - Svelte components organized by feature
- `src/lib/` - Utilities and services
- `src/stores/` - Svelte stores for global state (mapStore, userLocationStore, surveyStore)
- `src/routes/` - SvelteKit routes (pages and API endpoints)
- `src/routes/api/` - Server-side API proxies to OBA and OTP servers
- `src/config/` - Configuration files
- `src/locales/` - i18n JSON files (en is fallback, others lazy-loaded)

### Page Routes

- `/` - Main map view with search and modals
- `/stops/[stopID]` - Standalone stop page
- `/stops/[stopID]/schedule` - Stop schedule page

### API Layer

Server-side API routes in `src/routes/api/` proxy requests to external services:

- `api/oba/*` - OneBusAway REST API (stops, routes, arrivals, trips, alerts)
- `api/otp/plan` - OpenTripPlanner for trip planning
- `api/regions` - Region configuration

The OBA SDK is configured in `src/lib/obaSdk.js` with `handleOBAResponse()` for standardized error handling.

### Map Provider Abstraction

All map providers (`src/lib/Provider/`) implement the same interface:

- `GoogleMapProvider.svelte.js` - Google Maps implementation
- `OpenStreetMapProvider.svelte.js` - Leaflet/OSM implementation
- `ArcGISMapProvider.svelte.js` - ArcGIS Maps SDK implementation

Key methods: `initMap()`, `addMarker()`, `addVehicleMarker()`, `createPolyline()`, `panTo()`, `flyTo()`, `getBoundingBox()`

Configured via `PUBLIC_OBA_MAP_PROVIDER` env var ("osm", "google", or "arcgis").

### State Management

- Component state: Svelte 5 runes (`$state`, `$derived`)
- Global state: Svelte stores in `src/stores/`
- Modal state: Local `$state` in the component that owns the dialog, so it resets on unmount

### Internationalization

Configured in `src/lib/i18n.js`. English loaded synchronously as fallback; 24 other locales lazy-loaded. RTL support via `isRTL()` helper.

## Testing

- Framework: Vitest with jsdom environment
- Test files: `src/tests/` and `src/lib/__tests__/`
- Setup file: `vitest-setup.js` (mocks for env vars, i18n, SvelteKit stores, browser APIs)
- Coverage threshold: 70% for branches, functions, lines, statements
- Browser tests: `e2e/`, with Playwright. They build the app into `build-e2e/` with the settings in `e2e/env.ts` (your `.env` is ignored) and draw the map with the real ArcGIS SDK. Nothing reaches the network: `e2e/upstream.ts` stands in for the OBA and OTP servers and `e2e/basemaps.ts` for the map hosts. Each basemap there is one flat color, so a test tells which are drawn from a pixel.

When writing tests, the setup file already mocks `$env/static/public`, `$env/static/private`, `$env/dynamic/public`, `svelte-i18n`, `$app/stores`, and common browser APIs (ResizeObserver, IntersectionObserver, geolocation, localStorage, matchMedia). Tests that need to mutate dynamic env values should declare their own `vi.mock('$env/dynamic/public', ...)` with a getter pattern (see `LanguageSwitcher.test.js`, `src/tests/api/events.test.js`, or `src/tests/lib/Insights/Insights.test.js` for examples).

## Styling

- Lucide icons via `@lucide/svelte`, except transit-mode icons (bus, train, ferry, etc.), which use Font Awesome solid icons for legibility on the map (#643). `$components/icons/AppIcon.svelte` renders either kind where a slot can hold both.
- Brand colors configurable via `COLOR_*` env vars (processed at build time)

### Shadcn-Svelte First

Build UI from [Shadcn-Svelte](https://shadcn-svelte.com) components before using hand-written Tailwind. The components in `src/components/ui/` are already themed to the project's design system so reusing them keeps the UI consistent. Hand-rolled markup drifts from it.

When building or changing UI, work down this list and stop at the first option that fits:

1. **Use an installed component.** Check `src/components/ui/` for one that matches or comes close, and import it from `$components/ui/<name>`. If it comes close, adapt it with its own variants, sizes, and props, or a small `class` override, rather than rebuilding it from a `<div>` or `<button>`.
2. **Add a component from the registry.** If Shadcn-Svelte has a component for the job that isn't installed yet, add it with `npx shadcn-svelte add <name>` instead of building it by hand. `components.json` holds the style and aliases, so the CLI puts it in the right place. Commit the generated files along with the feature that uses them.
3. **Compose components.** Combine existing components (for example `input-group` with `button`, or `popover` with `calendar`) before writing custom markup.
4. **Fall back to Tailwind.** Only when no component fits, write Tailwind using the semantic theme tokens from `src/app.css` rather than raw palette colors, so the result still follows the theme and dark mode.

Files in `src/components/ui/` carry local fixes, so re-running `add` on an installed component can overwrite them. Check `git diff` afterward. When the change belongs in a shared component (a new variant, say), edit the component in `src/components/ui/` rather than overriding it at every call site.

## Environment Variables

`env-schema.json` defines every variable with its type, constraints, whether it's required, and any `deprecatedNames` (pre-rename aliases that `npm run validate-env` accepts with a warning) or `requiredWith` (a variable that becomes required once another is set). `deprecatedNames` is validation-only — the runtime fallback for an alias must be implemented separately, as in `src/lib/sidecarConfig.js`. Run `npm run validate-env` to check your `.env` file against the schema.

See `.env.example` for full list. Key variables:

- `PRIVATE_OBA_API_KEY` - OneBusAway API key
- `PUBLIC_OBA_SERVER_URL` - OBA server URL
- `PUBLIC_OBA_REGION_CENTER_LAT/LNG` - Region center coordinates
- `PUBLIC_OBA_MAP_PROVIDER` - "osm", "google", or "arcgis"
- `PUBLIC_ARCGIS_API_KEY` - ArcGIS API key (optional)
- `PUBLIC_ARCGIS_CUSTOM_BASEMAP_URL` - Custom ArcGIS vector-tile basemap: service URL, style JSON URL, or portal item link (optional)
- `PUBLIC_ARCGIS_CUSTOM_BASEMAP_DARK_URL` - Dark-mode variant of the custom basemap (optional)
- `PUBLIC_ARCGIS_CUSTOM_BASEMAP_MODE` - "replace" (default) or "overlay" (custom basemap drawn over the Esri basemap)
- `PUBLIC_OTP_SERVER_URL` - OpenTripPlanner server (optional, for trip planning)
- `PUBLIC_OBA_TIMEZONE` - IANA timezone for the transit region (e.g. "America/Los_Angeles"), required
- `PRIVATE_OBA_GEOCODER_PROVIDER` - Geocoding provider: "google" (with `PRIVATE_OBA_GEOCODER_API_KEY`) or "onebusaway" (with `PRIVATE_OBA_GEOCODER_URL`, and `PRIVATE_OBA_GEOCODER_API_KEY` if that geocoder needs a key)
