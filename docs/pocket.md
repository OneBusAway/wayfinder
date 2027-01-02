# OneBusAway Pocket mode

Wayfinder normally shows one region, from one OneBusAway server. In Pocket mode it shows every region
that OneBusAway Pocket publishes, hundreds of them, with no OneBusAway server. The map opens in the
region around the visitor, and moving the map moves to other regions.

[OneBusAway Pocket](https://github.com/OneBusAway/pocket) is a transit app for phones that keeps a
region's whole schedule on the phone. Each region is one file, a "bundle", built from the agencies'
public schedules. In Pocket mode the Wayfinder server downloads those same bundles and runs the same
code on them that the phone apps do. Riders' browsers download nothing extra.

## Turning it on

Pocket mode is on when both of these are set and `PUBLIC_OBA_SERVER_URL` is empty:

| Variable                   | Value                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ |
| `PUBLIC_POCKET_BUCKET_URL` | Where the regions are published: `https://regions.pocket.onebusaway.org/prod/` |
| `PUBLIC_POCKET_RELAY_URL`  | The real-time relay: `https://relay.pocket.onebusaway.org`                     |

If `PUBLIC_OBA_SERVER_URL` is also set, the OneBusAway server is used and the Pocket variables are
ignored, with a warning in the log. One that was set when Wayfinder was built counts too, unless the
running server sets it to an empty value.

These are optional:

| Variable                                                        | Use                                                                                                 |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `PUBLIC_POCKET_DEFAULT_REGION`                                  | Region to open in when nothing says where the visitor is (`wa-seattle`)                             |
| `PUBLIC_OBA_REGION_CENTER_LAT` / `PUBLIC_OBA_REGION_CENTER_LNG` | The same, as a place on the map. Used before the default region                                     |
| `PUBLIC_OBA_REGION_NAME`                                        | The name of the site, in the navigation bar. The default is OneBusAway                              |
| `PRIVATE_POCKET_GEOIP_URL`                                      | A service that says where an IP address is. See below                                               |
| `PRIVATE_POCKET_MAX_BUNDLE_MB`                                  | Megabytes of bundles to keep in memory. The default is 1024                                         |
| `PRIVATE_OBA_GEOCODER_API_KEY` or `PRIVATE_OBA_GEOCODER_URL`    | Lets riders search for addresses: see Geocoding in the README. Without it they can search for stops |

`PRIVATE_OBA_API_KEY`, `PUBLIC_OBA_TIMEZONE`, `PUBLIC_OTP_SERVER_URL` and `PRIVATE_OBA_AGENCY_FILTER`
aren't used.

### On your own machine

Put the settings in a file named `.env.pocket`, which git ignores:

```sh
PUBLIC_OBA_SERVER_URL=""
PUBLIC_OBA_REGION_CENTER_LAT=""
PUBLIC_OBA_REGION_CENTER_LNG=""
PUBLIC_OBA_REGION_NAME="OneBusAway"
PUBLIC_POCKET_BUCKET_URL="https://regions.pocket.onebusaway.org/prod/"
PUBLIC_POCKET_RELAY_URL="https://relay.pocket.onebusaway.org"
```

Then `npm run dev -- --mode pocket` loads it over `.env`, and plain `npm run dev` still runs with your
OneBusAway server.

## How it works

The code is in `src/lib/server/pocket/`.

- **The module.** The npm package `onebusaway-pocket-wasm` is OneBusAway Pocket's own code, compiled to
  WebAssembly. It reads bundles, works out arrivals and plans trips. `service.ts` calls it with JSON.
  It runs only on the server.
- **Regions.** `service.ts` reads the bucket's `manifest.json`, which lists the regions, and checks for
  a new one every 5 minutes. A region's bundle is downloaded the first time someone asks about that
  region, checked against the hash in the manifest, and kept in memory. When the limit is reached, the
  region used longest ago is dropped. All regions together are about 175 MB.
- **The list of regions.** The manifest says which country and states each region is in, and
  `RegionList.svelte` lists them by state, with a country's states and then every country a level up. A
  region that crosses state lines is under each state. With one country there is no list of countries.
  Regions from a manifest that doesn't say where they are make one list, by name.
- **Real-time.** `feeds.ts` fetches each agency's real-time feed from the relay when a rider needs it.
  The relay gets it from the agency and holds the keys. If a feed can't be fetched, riders see
  scheduled times. Arrivals wait at most 3 seconds for an agency's alerts: slow ones show
  the next time the page asks.
- **What is wrong with a feed.** The relay also knows why an agency has no live times, or an old
  schedule. After each update of a stop's arrivals, `FeedProblems.svelte` asks for it through
  `/api/pocket/problems`, and `src/lib/pocket/feedProblems.ts` picks what matters at that stop. The
  words are in `feed_problems` in `src/locales/`. For a problem Wayfinder has no words for, riders see
  the relay's own, in English.
- **A schedule that ran out.** Once the schedules of all the agencies at a stop have ended, its arrivals
  carry the last day as `scheduleRanOutOn`, which the OneBusAway API doesn't have. Where only most of
  an agency's schedule has ended, the module goes by the stop's own last day.
  `StopPane.svelte` then says when the schedule ran out, and looks for later buses only when asked to
  load more: an agency can still add one to its live times.
- **The OneBusAway API.** `oba.ts` has the same methods as the OneBusAway SDK and gives the same
  responses. `src/lib/obaSdk.js` uses it in Pocket mode, so most API routes and pages are the same code
  in both modes.
- **Trips.** `/api/otp/plan` plans trips with the module (`tripPlan.ts`) and answers in
  OpenTripPlanner's format. Both ends have to be in the same region.

### IDs

Every ID the browser sees starts with its region: stop `p1040` in `wa-seattle` is `wa-seattle_p1040`.
That is how a link to a stop finds its region. `src/lib/pocket/ids.ts` makes and reads these IDs. It
writes characters that can't go in an address, such as `/`, as `~2f`.

A stop is a place: when several agencies share a stop, it is one stop with all of their arrivals.
Place numbers stay the same when a region is published again. An agency's own stop ID
(`wa-seattle_kcm_431`) also works in links.

### Where the map opens

`start.ts` picks the first of these that gives a region:

1. The region in the address: `?region=wa-seattle`, or the region of a stop's page.
2. The region the rider chose last, kept in a cookie (`wf_region`) for a year.
3. The region around the visitor. See the next section.
4. `PUBLIC_OBA_REGION_CENTER_LAT` and `PUBLIC_OBA_REGION_CENTER_LNG`, then `PUBLIC_POCKET_DEFAULT_REGION`.
5. The region with the most agencies.

The cookie is written when the rider chooses a region: from the list, with a link, by moving the map
into it, or by opening a stop there. A region that Wayfinder only guessed (steps 3 to 5) is shown but
not kept, so a guess never replaces what the rider chose.

Each browser tab keeps its own current region, which can differ from the cookie: a rider can have
Seattle open in one tab and Tampa in another. Requests whose address has no ID to name a region (search,
the list of routes, the agencies' alerts, places for the trip planner) say which one they mean with
`?region=wa-seattle`. `withRegion` in `src/lib/pocket/currentRegion.svelte.ts` adds it, and any new
request of that kind must use it. The server reads the cookie only for a request without `?region=`,
which in practice is the first load of a page.

### Finding out where a visitor is

There are two ways, and both give only a rough location.

- **Headers from the CDN.** Cloudflare (turn on "Add visitor location headers"), Vercel and CloudFront
  can add the visitor's location to each request. Wayfinder reads it with no setup, and nothing about
  the visitor is sent anywhere. Use this if you can.
- **A lookup service.** Set `PRIVATE_POCKET_GEOIP_URL` to an address with `{ip}` in it, such as
  `https://ipwho.is/{ip}`. Wayfinder asks it when a visitor who hasn't chosen a region opens a page,
  waits at most 1.5 seconds, and remembers the answer for a day in memory, so it asks about each
  visitor once a day. If the service fails, it is asked again after a minute. **This sends visitors' IP
  addresses to another company.** Check that your privacy policy allows it, and the service's terms and
  limits.

With neither, visitors start in the default region. Behind a proxy, the server also needs to know the
visitor's address: see `ADDRESS_HEADER` in the
[Node adapter's documentation](https://svelte.dev/docs/kit/adapter-node#Environment-variables).

## Counting riders by region

Set `PUBLIC_ANALYTICS_PROVIDER` and its companions as in the README, and every event says which region
it is about:

- `region` is its ID, such as `wa-seattle`. For a stop or a route, it is the region of that stop or route.
- `region_source` is how the rider came to be there: `url`, `cookie` (their last visit), `ip`, `default`,
  `picked` (from the list), `opened` (a stop, route or trip), `map` (by moving it) or `located` (they
  shared their location in the default region).

A rider who moves to another region and stays five seconds is counted there with a page view of
`/region`, whose `from` is the region they left.

With Umami, make one website for all regions. Each event is tagged with its region, so **filter a
dashboard by tag** to see one region's visitors, page views and events. Events in the default region
have no tag until the rider does something that shows they are there: otherwise every visitor whose
place isn't known would count towards it. To find those, look for `region_source` `default` in the
events' data.

## What is different

- There are no surveys and no on-demand services. Both need a OneBusAway server.
- Without a geocoder, search and the trip planner find stops, not addresses. The trip planner does the
  same where OneBusAway's geocoder finds nothing, as in a country it doesn't cover.
- Panels that show an agency's data end with the credit its terms ask for (`credits` in the manifest,
  shown by `DataCredits.svelte`). A new panel of schedules or arrivals needs one too.
- Walking parts of a trip have a line on the map, a distance and a time, but no turn-by-turn steps.
- The trip planner always uses transit and walking.
- Alerts come from the agencies' real-time feeds.
- No alert opens by itself. One about a whole agency that matters and began within the last day is a
  row in the home panel, and only when the agency serves the stops around the rider (or the middle of
  the map, when it isn't known where they are).
- When the map is zoomed out past about 1.5 degrees (100 miles), no stops are loaded.

## Updating the module

`onebusaway-pocket-wasm` is built and published from the OneBusAway Pocket repository. Update it when
the log says that the manifest is newer than this version of Wayfinder reads, or to pick up fixes.

1. Install the new version. Its interface can change in any 0.x release, so keep the version exact:

   ```sh
   npm install --save-exact onebusaway-pocket-wasm@latest
   ```

2. If the bundle format changed, write the tests' small region again, from the Pocket repository:

   ```sh
   POCKET_WASM_FIXTURE_OUT=/path/to/wayfinder/src/tests/fixtures/pocket/test-region.boba \
     cargo test -p oba-pocket-wasm writes_the_fixture
   ```

3. If records changed, update their types in `src/lib/server/pocket/records.ts`.
4. Run `npm test`.
