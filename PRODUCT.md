# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary:** a transit rider about to travel, on a phone at or near a stop, checking when the next bus or train will really arrive.

Riders planning ahead (routes, schedules, trips) are served too, but come second when the two conflict.

Transit agencies deploy and brand Wayfinder. They are its operators, not its main audience.

## Product Purpose

Wayfinder is the next-generation OneBusAway web app, built to replace the older onebusaway-enterprise-webapp. It succeeds when a rider can quickly find their stop and trust the arrival time they see.

## Positioning

- **Agency-branded:** each agency runs it under its own name, logo and colors.
- **Open source:** agencies can host it themselves without vendor lock-in.
- **Real-time first:** live arrivals and vehicle positions come from the agency's own OneBusAway server.
- **Direct rider link:** agencies reach riders through service alerts and surveys.

## Operating Context

- The map is the home screen. Stops also have standalone and schedule pages.
- A deployment normally covers one region. In the optional Pocket mode there is no OneBusAway server, and one deployment covers many published regions.

## Capabilities and Constraints

- Stop, route and address search; real-time arrivals; vehicle positions; stop schedules; favorites.
- Some features depend on the deployment and may be absent: trip planning (OpenTripPlanner), service alerts and surveys (Sidecar), and on-demand service zones and booking details (server support required).
- Features must work on all three map providers: Google Maps, OpenStreetMap and ArcGIS.
- Built with SvelteKit and Svelte 5. UI starts from the Shadcn-Svelte components in `src/components/ui/`; see `CLAUDE.md`.

## Brand Commitments

- Every screen must work with any agency's logo and brand colors, in light and dark mode. Colors are set per deployment with `COLOR_*` variables.
- Transit-mode icons use Font Awesome solid icons for legibility on the map; other icons use Lucide.

## Evidence on Hand

- Default configuration in `.env.example` points to the Puget Sound region.
- Past feature designs are in `docs/superpowers/specs/`.
- No testimonials, usage figures or rider research are in the repository. Do not invent any.

## Product Principles

1. The next arrival comes first.
2. The agency's identity leads, not Wayfinder's.
3. A feature isn't finished until it works across themes, languages and map providers.
4. When an optional service is absent, the rest of the app still works cleanly.

## Accessibility & Inclusion

- WCAG AA is the required standard.
- Layouts must hold up in all 25 supported languages, including right-to-left ones.
