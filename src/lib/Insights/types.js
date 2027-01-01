/* eslint-disable no-restricted-syntax */
/**
 * @typedef {Object} AnalyticsEnvelope
 * @property {string} name      Event name (e.g. "pageview", "search", "click").
 * @property {string} url       Path on the site (e.g. "/", "/stop").
 * @property {string} [id]      Persisted anonymous per-browser id (localStorage), forwarded
 *                               so Umami can tell apart visitors who share an address and a
 *                               browser. Omitted when storage is unavailable.
 * @property {string} [referrer]
 * @property {string} [title]
 * @property {string} [language]
 * @property {string} [screen]  Format "WIDTHxHEIGHT".
 * @property {Object} [props]   Event-specific properties.
 */

/**
 * @typedef {Object} RequestContext
 * @property {string} userAgent  Forwarded from the originating browser.
 * @property {string} clientIp   The visitor's address, or '' when it isn't known.
 */

export {};
