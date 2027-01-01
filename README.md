<img width="2172" height="724" alt="OneBusAway Wayfinder Fox Bus Logo" src="https://github.com/user-attachments/assets/36fc088b-c207-4e21-93fc-934c807c426f" />

# Wayfinder

[![Coverage Status](https://coveralls.io/repos/github/OneBusAway/wayfinder/badge.svg)](https://coveralls.io/github/OneBusAway/wayfinder)

This is the next-generation OneBusAway web application, built on top of [SvelteKit](https://kit.svelte.dev). It is designed to replace the [onebusaway-enterprise-webapp](https://github.com/OneBusAway/onebusaway-application-modules) project. This project is under active development!

## Developing

```bash
npm install
cp .env.example .env
# edit .env with your values, then check them:
npm run validate-env
npm run dev
```

Required and optional variables are listed in `.env.example`. Run `npm run validate-env` to check your `.env` against `env-schema.json` before starting the app.

## Testing and checks

```bash
npx vitest run        # run the test suite once
npm run test          # run the test suite in watch mode
npm run lint          # prettier + eslint
npm run prepush       # format, lint, and test (handy before opening a PR)
```

## `.env` File Keys

See `.env.example` for an example of the required keys and values.

### Analytics

- `PUBLIC_ANALYTICS_PROVIDER` - enum (optional): which backend to use. `"none"` (default — disabled), `"plausible"`, or `"umami"`.
- `PUBLIC_ANALYTICS_DOMAIN` - string (optional): site identifier sent to the backend. For Plausible, this is the site domain registered in the account. For Umami, this is the literal hostname sent as `payload.hostname`.
- `PUBLIC_ANALYTICS_API_HOST` - string (optional): upstream base URL (Plausible appends `/api/event`; Umami appends `/api/send`).
- `PUBLIC_ANALYTICS_WEBSITE_ID` - string (optional): required at runtime when `PUBLIC_ANALYTICS_PROVIDER="umami"`; ignored otherwise.

With Umami, the address a visitor is first seen at each month is kept in a cookie (`wf_address`) in their browser until the month ends. Umami makes its visitor ID from the address, and would otherwise count one person again on each network they use. In Pocket mode, events also say which region they are about: see [Counting riders by region](docs/pocket.md#counting-riders-by-region).

### Internationalization

- `PUBLIC_LANGUAGE_SWITCHER_ENABLED` - string: (optional) Set to `"false"` to hide the language switcher in the navigation bar. Defaults to `"true"`.
- `PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT` - string: (optional) Format for displaying language in the top menu button. Options: `"native"` (default), `"english"`, `"native-english"`, `"english-native"`, `"code"`.
- `PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT` - string: (optional) Format for displaying languages in the dropdown menu. Options: `"native-english"` (default), `"native"`, `"english"`, `"english-native"`, `"code"`.

### Prometheus Metrics

- `PUBLIC_METRICS_ENABLED` - boolean: (optional) Set to `"true"` to expose the Prometheus `/metrics` endpoint and record request latency histograms. Defaults to `false`.
- `PUBLIC_METRICS_ORGANIZATION` - string: (required when `PUBLIC_METRICS_ENABLED` is `"true"`) Set to the exact OBACloud Organization.name value, for example `"Sound Transit"`.

When `PUBLIC_METRICS_ENABLED=true`, `/metrics` is served without authentication on the public app port. Restrict access at the proxy or network level.

### Text and Images

- `PUBLIC_OBA_REGION_NAME` - string: (required) displayed in the header. In Pocket mode, where riders choose the region, it's the name of the site.
- `ABOUT_MARKDOWN_FILE` - string: (optional) A Markdown file about your site, as a path from the project's folder or an absolute one. It adds an About button to the navigation bar, which opens the text in a dialog. The file is read when Wayfinder is built, and HTML in it is kept as it is. Keep yours outside the project and there's nothing to commit. `about/onebusaway.md` is only for wayfinder.onebusaway.org: it says things that aren't true of other sites, such as that no transit agency is behind it.
- `PUBLIC_OBA_LOGO_URL` - string: (required) The URL of your transit agency's logo, or `/oba-logo.svg` for the OneBusAway logo that ships with Wayfinder. Can be empty to show no logo, but the build fails if it isn't set at all.
- `OBA_LOGO_URL_DARK` - string: (optional) The URL of your transit agency's logo for dark mode. Falls back to `PUBLIC_OBA_LOGO_URL` if not specified.
- `SHOW_REGION_NAME_IN_NAV_BAR` - boolean: (optional) Set to "false" to hide the region name text in the navigation bar. Defaults to true.
- `PRIVATE_MANIFEST_ICON_192_URL` - string: (optional) URL to the 192×192 Android manifest icon (used for Add to Home Screen). Defaults to `/android-chrome-192x192.png` if not specified.
- `PRIVATE_MANIFEST_ICON_512_URL` - string: (optional) URL to the 512×512 Android manifest icon (used for Add to Home Screen). Defaults to `/android-chrome-512x512.png` if not specified.
- `PUBLIC_APPLE_TOUCH_ICON_URL` - string: (optional) URL to the Apple touch icon used on iOS home screens. Defaults to `/apple-touch-icon.png` if not specified.
- `PUBLIC_FAVICON_URL` - string: (optional) URL to the browser tab favicon. Defaults to `/favicon.png` if not specified.
- `PUBLIC_NAV_BAR_LINKS` - JSON string: (required) A dictionary of the links displayed across the navigation bar.

### Colors

Customize the application's color scheme via environment variables:

- `COLOR_BRAND_PRIMARY` - string: (optional) Primary brand color for nav bar and buttons. Default: "#78aa36".
- `COLOR_BRAND_PRIMARY_FOREGROUND` - string: (optional) Text color on brand-colored surfaces. Default: "#ffffff".
- `COLOR_BRAND_ACCENT` - string: (optional) Accent color for links, selected states, focus rings. Default: "#486621".
- `COLOR_SURFACE` - string: (optional) Background color for panels and surfaces. Default: "#ffffff".
- `COLOR_SURFACE_FOREGROUND` - string: (optional) Text color on surfaces. Default: "#000000".

> **Note:** Color variables (`COLOR_*`) are processed at build time by Tailwind CSS. After changing any color values, you must rebuild the application (`npm run build`) for changes to take effect.

#### Generated Primary Palette

A full 10-shade color palette is automatically generated from `COLOR_BRAND_ACCENT`:

| Shade         | Description                                  |
| ------------- | -------------------------------------------- |
| `primary-50`  | Very light (95% white)                       |
| `primary-100` | Light (90% white)                            |
| `primary-200` | Light (75% white)                            |
| `primary-300` | Light-medium (60% white)                     |
| `primary-400` | Slightly lighter than base (30% white)       |
| `primary-500` | **Base color** (equals `COLOR_BRAND_ACCENT`) |
| `primary-600` | Slightly darker (15% black)                  |
| `primary-700` | Medium-dark (30% black)                      |
| `primary-800` | Dark (45% black)                             |
| `primary-900` | Very dark (60% black)                        |

Use these in Tailwind classes: `bg-primary-500`, `text-primary-700`, `border-primary-300`, etc.

## Calendar Configuration

- `PUBLIC_CALENDAR_FIRST_DAY_OF_WEEK` - number: (optional) Sets the first day of the week for calendar components. Use 0 for Monday, 1 for Tuesday, 2 for Wednesday, 3 for Thursday, 4 for Friday, 5 for Saturday, 6 for Sunday. Defaults to 0 (Monday).

### OBA Server

- `PUBLIC_OBA_SERVER_URL` - string: (required) Your OBA API server's URL.
- `PUBLIC_OBA_REGION_CENTER_LAT` - float: (required) The region's center latitude.
- `PUBLIC_OBA_REGION_CENTER_LNG` - float: (required) The region's center longitude.
- `PRIVATE_OBA_API_KEY` - string: (required) Your OneBusAway REST API server key.
- `PRIVATE_OBA_AGENCY_FILTER` - string: (optional) Comma-separated agency IDs to restrict this instance to a subset of agencies. Leave empty to show all agencies (default). Affects search results, stop listings, arrivals, schedules, and alerts.

### OneBusAway Pocket

Wayfinder can also show hundreds of regions without a OneBusAway server: see [Pocket mode](docs/pocket.md).

### Sidecar

Sidecar (formerly Obaco, or OneBusAway.co) supplies service alerts and rider surveys.

- `PRIVATE_SIDECAR_API_BASE_URL` - string: (optional) Your Sidecar server base URL, including the path prefix `/api/v1`, e.g. `https://sidecar.onebusaway.org/api/v1`.
- `PRIVATE_SIDECAR_REGION_ID` - string: (required if `PRIVATE_SIDECAR_API_BASE_URL` is provided). Without it the alerts endpoint returns 204 and the surveys endpoint returns an empty list; survey submission and updates still work, since they aren't region-scoped.
- `PRIVATE_SIDECAR_SHOW_TEST_ALERTS` - boolean: (optional) Show test alerts on the website. Don't set this value in production.

The pre-rename names `PRIVATE_OBACO_API_BASE_URL`, `PRIVATE_REGION_ID`, and `PRIVATE_OBACO_SHOW_TEST_ALERTS` are still honored as fallbacks, and each logs a deprecation warning on first use. They will be removed in a future release. A `PRIVATE_SIDECAR_*` variable takes precedence over its pre-rename name only when it holds a non-empty value — set to an empty string it counts as unset, and the pre-rename name still takes effect.

### Maps

- `PUBLIC_OBA_GOOGLE_MAPS_API_KEY` - string: (optional) Your Google API key.
- `PUBLIC_OBA_MAP_PROVIDER` - string: Use "osm" for OpenStreetMap, "google" for Google Maps, or "arcgis" for ArcGIS Maps SDK.
- `PUBLIC_ARCGIS_API_KEY` - string: (optional) ArcGIS API key. Public/basic ArcGIS basemaps work without one; secured services require one.
- `PUBLIC_ARCGIS_CUSTOM_BASEMAP_URL` - string: (optional) A custom ArcGIS vector-tile basemap. Accepts a `VectorTileServer` URL, a style JSON URL, or a link to a vector tile portal item on ArcGIS Online or an ArcGIS Enterprise portal (`https://<portal>/home/item.html?id=<item id>`). Use the portal item link for a styled item; the bare `VectorTileServer` URL only carries the service's default style. The item and its tile service must be shared publicly.
- `PUBLIC_ARCGIS_CUSTOM_BASEMAP_DARK_URL` - string: (optional) A dark-mode variant of the custom basemap, in any of the same forms. Without it, the custom basemap is shown in both light and dark mode.
- `PUBLIC_ARCGIS_CUSTOM_BASEMAP_MODE` - string: (optional) `replace` (default) shows only the custom basemap. `overlay` draws it on top of the standard Esri basemap, which follows the light/dark theme. Use `overlay` when the custom basemap covers only part of the region, such as a campus.

For example, a campus basemap published from an ArcGIS Enterprise portal, with light and dark styles, layered over the Esri basemap:

```
PUBLIC_OBA_MAP_PROVIDER="arcgis"
PUBLIC_ARCGIS_CUSTOM_BASEMAP_URL="https://gis.example.edu/portal/home/item.html?id=<light style item id>"
PUBLIC_ARCGIS_CUSTOM_BASEMAP_DARK_URL="https://gis.example.edu/portal/home/item.html?id=<dark style item id>"
PUBLIC_ARCGIS_CUSTOM_BASEMAP_MODE="overlay"
```

### Geocoding

- `PRIVATE_OBA_GEOCODER_PROVIDER` - string: (required) Your Geocoder service: "google" for the Google Places SDK, or "onebusaway" for OneBusAway's own geocoder. It is read when Wayfinder is built.
- `PRIVATE_OBA_GEOCODER_API_KEY` - string: (optional) The key for the geocoder. For Google, ensure that the Geocoder and Places API permissions are enabled. `https://geocoder.onebusaway.org` needs one too, but your own copy of OneBusAway's geocoder may not. When you change the provider, change the key: whatever is here is sent to the one you pick.
- `PRIVATE_OBA_GEOCODER_URL` - string: (optional) The address of OneBusAway's geocoder, e.g. `https://geocoder.onebusaway.org` or `http://localhost:8080`. Redirects are not followed. Only Wayfinder's server talks to it.

### Trip Planner

- `PUBLIC_OTP_SERVER_URL` - string: (optional) Your OpenTripPlanner 1.x-compatible trip planner server URL.
- `PUBLIC_OBA_TIMEZONE` - string: (required) IANA timezone for the transit region (e.g. `"America/Los_Angeles"`). Dates and times in the trip planner are expressed in this timezone so they match the transit agency's schedule, regardless of the user's or server's local timezone.
- `PUBLIC_DISTANCE_UNIT` - string: (optional) Default distance unit for the trip planner. Use "metric" for kilometers/meters or "imperial" for miles/feet. If not set, auto-detects from the user's browser locale (US browsers get imperial, others get metric). Users can override this in Trip Options.

## URL Parameters

You can link directly to a specific location on the map using URL query parameters:

| Parameter | Description                         | Example     |
| --------- | ----------------------------------- | ----------- |
| `lat`     | Latitude of the initial map center  | `47.6062`   |
| `lng`     | Longitude of the initial map center | `-122.3321` |

**Example URL:**

```
https://your-wayfinder-instance.com/?lat=47.6062&lng=-122.3321
```

**Validation rules:**

- Both `lat` and `lng` must be provided together
- Latitude must be between -90 and 90
- Longitude must be between -180 and 180
- Coordinates must be within 200km of the configured region center (`PUBLIC_OBA_REGION_CENTER_LAT`/`PUBLIC_OBA_REGION_CENTER_LNG`)

When valid coordinates are provided, the map will center on that location and place a location marker there. The URL parameters are automatically cleaned from the browser address bar after being applied.

## Building

To create a production version of your app:

```bash
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://kit.svelte.dev/docs/adapters) for your target environment.

## Contributing

Want to contribute? Check out [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on finding issues, opening PRs, and code style.
