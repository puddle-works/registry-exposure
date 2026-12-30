/**
 * A fixture registry for the tests: a fake of the registry's web API and of
 * the swamp commands `run` uses, replying in the shapes the live registry and
 * swamp gave on 29 and 30 December 2026 (status codes, bodies, exit codes,
 * standard output and standard error). As live, `yankedAt` and `yankReason`
 * are on each version row and on a version read's `version` object, and
 * `deprecatedAt` only at the top level: deprecation is the extension's. Every
 * value is made up.
 *
 * @module
 */
import type { FetchRegistry, WebReply } from "../_lib/signed_out.ts";
import type { RunSwamp, SwampReply } from "../_lib/signed_in.ts";

/** One version of a fixture extension. */
export interface FixtureVersion {
  version: string;
  yankReason?: string;
}

/** One fixture extension. */
export interface FixtureExtension {
  name: string;
  /** Newest last. */
  versions: FixtureVersion[];
  /** Only signed in can see it. */
  private?: boolean;
  /** Text echoed in its description. */
  description?: string;
  /** Deprecated, with this reason: `deprecatedAt` set at the top level. */
  deprecationReason?: string;
  /** Leave `deprecatedAt` out of every reply. */
  noDeprecatedField?: boolean;
  /**
   * Yanked as a whole, with this reason. How the extension's own lookup
   * answers then is not seen live: `wholeYank` says which form to give.
   */
  yankReason?: string;
  /** `200`: info answers with a top-level `yankedAt`; `410`: it answers 410 yanked. */
  wholeYank?: "200" | "410";
}

/** The signed-in account the fake swamp answers whoami with. */
export const ACCOUNT = {
  username: "sample-user",
  name: "Sample User",
  email: "someone@example.com",
};

/** The default fixture: one extension, its first version yanked. */
export const WIDGET: FixtureExtension = {
  name: "@example/widget",
  versions: [
    { version: "2026.01.01.1", yankReason: "Superseded by 2026.01.03.1" },
    { version: "2026.01.02.1" },
    { version: "2026.01.03.1" },
  ],
};

/** A call the fake swamp saw. */
export interface SwampCall {
  args: string[];
  cwd: string;
  env: Record<string, string>;
  /** For a pull: the files in its --repo-dir when it was called. */
  repoFiles?: string[];
}

/** Options of the fixture. */
export interface FixtureOptions {
  extensions?: FixtureExtension[];
  /** The whoami reply; null means swamp is not signed in. */
  account?: typeof ACCOUNT | null;
  /** Answers a web request first, when it returns a reply. */
  web?: (url: string) => WebReply | undefined;
  /** Answers a swamp call first, when it returns a reply. */
  swamp?: (args: string[]) => SwampReply | undefined;
  /** Search pages hold this many results. */
  perPage?: number;
  /** The author fields the registry answers with. */
  author?: { username: string; displayName: string };
}

/** The fakes, and what they saw. */
export interface Fixture {
  fetchRegistry: FetchRegistry;
  runSwamp: RunSwamp;
  webCalls: string[];
  swampCalls: SwampCall[];
}

const BASE = "https://swamp-club.com/api/v1/extensions/";
const AUTH_GATE = JSON.stringify(
  {
    error:
      "swamp requires a swamp-club.com account to run.\n\n  Run `swamp auth login` to create an account or sign in.",
    code: "auth_gate_blocked",
    reason: { kind: "no_credential" },
    temporary: false,
  },
  null,
  2,
);

/**
 * A made-up home folder. It is put together when the tests run so that the
 * repo's own scan for home-folder paths, which reads this file as text, finds
 * none: no real home folder is in the tests.
 */
export const SAMPLE_HOME = ["", "Users", "sample-user"].join("/");
/** Another made-up home folder, in the Linux form. */
export const OTHER_HOME = ["", "home", "other"].join("/");

/** swamp's reply when it is not signed in. */
export const NOT_SIGNED_IN: SwampReply = {
  code: 1,
  stdout: "",
  stderr: AUTH_GATE + "\n",
};

/** `swamp auth whoami --json`'s reply when it is not signed in, as swamp gives it. */
export const WHOAMI_NOT_SIGNED_IN: SwampReply = {
  code: 1,
  stdout: "",
  stderr: JSON.stringify(
    { error: "Not authenticated. Run 'swamp auth login' to sign in." },
    null,
    2,
  ) + "\n",
};

/** The top-level yank and deprecation fields of an extension's replies. */
function topLevel(e: FixtureExtension): Record<string, unknown> {
  const out: Record<string, unknown> = {
    yankedAt: e.yankReason ? "2026-01-05T00:00:00.000Z" : null,
    yankReason: e.yankReason ?? null,
  };
  if (!e.noDeprecatedField) {
    out.deprecatedAt = e.deprecationReason ? "2026-01-06T00:00:00.000Z" : null;
    out.deprecationReason = e.deprecationReason ?? null;
  }
  return out;
}

const json = (status: number, body: unknown): WebReply => ({
  status,
  body: JSON.stringify(body),
});
const ok = (stdout: unknown): SwampReply => ({
  code: 0,
  stdout: JSON.stringify(stdout, null, 2) + "\n",
  stderr: "",
});
const fail = (error: string): SwampReply => ({
  code: 1,
  stdout: "",
  stderr: JSON.stringify({ error }, null, 2) + "\n",
});

function latest(e: FixtureExtension): string {
  return e.versions[e.versions.length - 1].version;
}

/** Makes the fixture registry. */
export function fixtureRegistry(opts: FixtureOptions = {}): Fixture {
  const exts = opts.extensions ?? [WIDGET];
  const account = opts.account === undefined ? ACCOUNT : opts.account;
  const author = opts.author ??
    { username: "pub-person", displayName: "Pub Person" };
  const perPage = opts.perPage ?? 100;
  const webCalls: string[] = [];
  const swampCalls: SwampCall[] = [];
  const byName = new Map(exts.map((e) => [e.name, e]));

  const summaryOf = (e: FixtureExtension) => ({
    name: e.name,
    description: e.description ?? `The ${e.name} fixture.`,
    latestVersion: latest(e),
    labels: [],
    repository: "https://example.com/repo",
  });
  const search = (q: string, collective: string, signedIn: boolean) =>
    exts.filter((e) =>
      e.name.startsWith(`@${collective}/`) &&
      !q.includes("/") &&
      e.name.split("/").pop()!.includes(q) &&
      (signedIn || !e.private)
    ).map(summaryOf);
  const page = <T>(all: T[], p: number) =>
    all.slice((p - 1) * perPage, p * perPage);

  const fetchRegistry: FetchRegistry = (url) => {
    webCalls.push(url);
    const first = opts.web?.(url);
    if (first) return Promise.resolve(first);
    if (!url.startsWith(BASE)) return Promise.resolve(json(404, {}));
    const u = new URL(url);
    const rest = url.slice(BASE.length).split("?")[0];
    if (rest === "search") {
      const all = search(
        u.searchParams.get("q") ?? "",
        u.searchParams.get("collective") ?? "",
        false,
      );
      const p = Number(u.searchParams.get("page") ?? "1");
      return Promise.resolve(json(200, {
        extensions: page(all, p),
        meta: { total: all.length, page: p, perPage },
      }));
    }
    const m = /^([^/@]+)(?:@([^/]+))?(\/versions|\/checksum)?$/.exec(rest);
    const name = m ? decodeURIComponent(m[1]) : "";
    const e = byName.get(name);
    if (!m || !e || e.private) {
      return Promise.resolve(json(404, { error: "Extension not found" }));
    }
    const [, , version, tail] = m;
    if (!version && !tail) {
      if (e.yankReason && e.wholeYank === "410") {
        return Promise.resolve(json(410, {
          error: "Extension has been yanked",
          reason: e.yankReason,
        }));
      }
      return Promise.resolve(json(200, {
        id: "00000000-0000-4000-8000-000000000001",
        name: e.name,
        description: e.description ?? `The ${e.name} fixture.`,
        latestVersion: latest(e),
        isPrivate: false,
        ...topLevel(e),
        author,
      }));
    }
    if (!version && tail === "/versions") {
      const all = [...e.versions].reverse().map((v) => ({
        version: v.version,
        channel: "stable",
        publishedAt: "2026-01-01T00:00:00.000Z",
        yankedAt: v.yankReason ? "2026-01-04T00:00:00.000Z" : null,
        yankReason: v.yankReason ?? null,
      }));
      const p = Number(u.searchParams.get("page") ?? "1");
      return Promise.resolve(json(200, {
        versions: page(all, p),
        meta: { total: all.length, page: p, perPage },
      }));
    }
    const v = e.versions.find((x) => x.version === version);
    if (!v) return Promise.resolve(json(404, { error: "Version not found" }));
    if (tail === "/checksum") {
      return Promise.resolve(
        v.yankReason
          ? json(410, {
            error: "Version has been yanked",
            reason: v.yankReason,
          })
          : json(200, { checksum: "0".repeat(64) }),
      );
    }
    return Promise.resolve(json(200, {
      name: e.name,
      latestVersion: latest(e),
      version: {
        version: v.version,
        description: e.description ?? `The ${e.name} fixture.`,
        yankedAt: v.yankReason ? "2026-01-04T00:00:00.000Z" : null,
        yankReason: v.yankReason ?? null,
      },
      ...topLevel(e),
      author: null,
    }));
  };

  const runSwamp: RunSwamp = async (args, { cwd, env }) => {
    const call: SwampCall = { args, cwd, env };
    swampCalls.push(call);
    if (args[0] === "extension" && args[1] === "pull") {
      const dir = args[args.indexOf("--repo-dir") + 1];
      const files: string[] = [];
      for await (const f of Deno.readDir(dir)) files.push(f.name);
      call.repoFiles = files.sort();
    }
    const first = opts.swamp?.(args);
    if (first) return first;
    const [group, cmd, target] = args;
    if (!account) {
      return group === "auth" && cmd === "whoami"
        ? WHOAMI_NOT_SIGNED_IN
        : NOT_SIGNED_IN;
    }
    if (group === "auth" && cmd === "whoami") {
      return ok({
        authenticated: true,
        id: "00000000-0000-4000-8000-000000000002",
        serverUrl: "https://swamp-club.com",
        collectives: [],
        ...account,
      });
    }
    if (group !== "extension") return fail("unknown command");
    if (cmd === "search") {
      const collective = args[args.indexOf("--collective") + 1];
      const p = args.includes("--page")
        ? Number(args[args.indexOf("--page") + 1])
        : 1;
      const all = search(target, collective, true);
      return ok({
        extensions: page(all, p),
        meta: { total: all.length, page: p, perPage },
      });
    }
    const at = target.lastIndexOf("@");
    const name = at > 0 ? target.slice(0, at) : target;
    const version = at > 0 ? target.slice(at + 1) : null;
    const e = byName.get(name);
    if (cmd === "info") {
      if (!e) return fail(`Extension ${name} not found in the registry.`);
      return ok({
        name: e.name,
        description: e.description ?? `The ${e.name} fixture.`,
        latestVersion: latest(e),
        author,
        pullCount: 3,
        ...topLevel(e),
      });
    }
    if (cmd === "pull") {
      if (!e) return fail(`Extension ${name} not found in the registry.`);
      const v = e.versions.find((x) => x.version === version);
      if (!v) {
        return fail(
          `Could not determine which release channel ${target} is published on (the registry lists it on no release channel), so what it would replace cannot be stated. Nothing was changed.`,
        );
      }
      if (v.yankReason) {
        return fail(
          `Extension API error (HTTP 410): Version has been yanked (${v.yankReason}) [${BASE}${
            encodeURIComponent(name)
          }@${version}/checksum]`,
        );
      }
      const lines = [
        { name, version, channel: "stable", previous: null },
        { integrity: "verified", name, version },
        { warnings: [] },
        {
          name,
          version,
          extractedFiles: [`.swamp/pulled-extensions/${name}/x.ts`],
        },
      ];
      return {
        code: 0,
        stdout: lines.map((l) => JSON.stringify(l, null, 2)).join("\n") + "\n",
        stderr: "",
      };
    }
    return fail("unknown command");
  };

  return { fetchRegistry, runSwamp, webCalls, swampCalls };
}
