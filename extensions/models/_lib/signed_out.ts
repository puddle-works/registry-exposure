/**
 * The signed-out half: the registry's public web API, asked with no
 * credential. swamp itself refuses to run signed out (`auth_gate_blocked`),
 * so this half asks the API the way an anonymous caller would.
 *
 * Only GETs under the extensions API are made, never the download, which adds
 * to a version's pull count; a checksum lookup counts nothing (793-1 A).
 *
 * @module
 */

/** The registry both halves ask. */
export const REGISTRY = "https://swamp-club.com";
/** Where every signed-out request goes. */
export const BASE = `${REGISTRY}/api/v1/extensions/`;

/** A web reply: its status and body, or why there was none. */
export type WebReply =
  | { status: number; body: string }
  | { error: "timeout" | "unreachable" | "failed" };

/** Asks the registry for one URL. Tests give a fake. */
export type FetchRegistry = (url: string) => Promise<WebReply>;

const enc = (name: string) => encodeURIComponent(name);

/** The URLs this half asks, and no others. */
export const urls = {
  /** One page of a search for a name's last part, within its collective. */
  search: (shortName: string, collective: string, page: number): string =>
    `${BASE}search?q=${enc(shortName)}&collective=${
      enc(collective)
    }&perPage=100&page=${page}`,
  /** The extension. */
  extension: (name: string): string => `${BASE}${enc(name)}`,
  /** One page of its version list. */
  versions: (name: string, page: number): string =>
    `${BASE}${enc(name)}/versions?perPage=100&page=${page}`,
  /** One version. */
  version: (name: string, version: string): string =>
    `${BASE}${enc(name)}@${version}`,
  /** One version's checksum: what a pull asks first. */
  checksum: (name: string, version: string): string =>
    `${BASE}${enc(name)}@${version}/checksum`,
};

const ALLOWED =
  /^https:\/\/swamp-club\.com\/api\/v1\/extensions\/(?:search\?[^/]*|%40[^/?@]+(?:\/versions\?[^/]*|@[^/?@]+(?:\/checksum)?)?)$/;

/** The time limit of one request. */
export const WEB_TIMEOUT_MS = 30_000;

/**
 * Asks the registry with a plain GET: no credential, no cookie, no redirect
 * followed, only an `accept` header. A URL outside the extensions API, the
 * download among them, is never requested.
 */
export const realFetch: FetchRegistry = async (url) => {
  if (!ALLOWED.test(url)) return { error: "failed" };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WEB_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      headers: { accept: "application/json" },
      signal: stop.signal,
    });
    return { status: res.status, body: await res.text() };
  } catch {
    return { error: stop.signal.aborted ? "timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
};
