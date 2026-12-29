/**
 * @puddleworks/registry-exposure — Probe registry replies and exposure
 *
 * For a list of swamp extensions, each optionally with versions, run read-only
 * registry lookups (search, info, version listing and a pull check) once as the
 * signed-in swamp user on this computer and once signed out with no credential,
 * store each lookup's reply and exit code, and report for each version whether
 * each kind of caller can still list, read or pull it; it yanks, publishes and
 * changes nothing, and pull checks use a throwaway folder that is always
 * deleted.
 *
 * Output: One dated result stored per run. For each extension: every lookup
 * made, with the caller (signed in or signed out), what was asked, the exit
 * code or HTTP status and the reply as the registry gave it, with only secrets,
 * the download link's signature, email addresses, home-folder paths, this
 * computer's name, the signed-in account's own names and author names replaced
 * by a marked placeholder, each replacement listed by where it was. Then one
 * line per version: whether it is yanked, and for each kind of caller whether
 * it is listed, readable and pullable (yes, no, or unknown where no lookup for
 * that caller answers it), with the version's yank reason when there is one.
 * Counts of extensions, versions and lookups, and any lookup that failed for a
 * reason other than the answer itself (swamp not signed in, the registry
 * unreachable, a time-out).
 *
 * Out of scope:
 * - Yanking, publishing or changing visibility
 * - Installing anything into a real swamp repo; pull checks use a throwaway
 * folder
 *
 * The signed-in half is swamp itself, with this computer's own sign-in; swamp
 * refuses to run signed out, so the signed-out half asks the registry's public
 * web API with no credential. A pull check of a version that can be pulled
 * adds 1 to its pull count on the registry (793-1 A); nothing else changes.
 *
 * @module
 */
import { z } from "npm:zod@4";
import {
  checkVersionCount,
  InputError,
  parseExtensions,
  typedWords,
  VERSION,
  type Wanted,
} from "./_lib/names.ts";
import { type HiddenAt, makeHider } from "./_lib/hide.ts";
import {
  type FetchRegistry,
  realFetch,
  REGISTRY,
  urls,
} from "./_lib/signed_out.ts";
import {
  childEnv,
  commands,
  realSwamp,
  type RunSwamp,
} from "./_lib/signed_in.ts";
import {
  answer,
  type FailureKind,
  type LookupKind,
  newestFirst,
  type Reading,
  readSwamp,
  readWeb,
  readWhoami,
  REASONS,
} from "./_lib/summary.ts";

/** Settings fixed once per model instance by the builder, not the person running it. */
export const GlobalArgsSchema = z.object({});
/** The settings, as the run method receives them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/** Arguments for `run` — one per specification input. */
export const RunArgsSchema = z.object({
  extensions: z.string().min(1).describe(
    "The extensions to check, separated by commas, spaces or new lines, each as @collective/name, or @collective/name@VERSION to check only that version (repeat the name for more than one). With no version, every version the registry lists is checked, and the latest.",
  ),
});
/** The inputs of one run. */
export type RunArgs = z.infer<typeof RunArgsSchema>;

const AnswerSchema = z.enum(["yes", "no", "unknown"]);
const FAILURE_KINDS = Object.keys(REASONS) as [FailureKind, ...FailureKind[]];
const FailureSchema = z.object({
  kind: z.enum(FAILURE_KINDS),
  reason: z.string(),
});
const CallerSchema = z.enum(["signed-in", "signed-out"]);
const LookupKindSchema = z.enum([
  "search",
  "info",
  "visibility",
  "versions",
  "version",
  "pull-check",
]);

/** One lookup, with its reply as received but for the hidden parts. */
export const LookupSchema = z.object({
  caller: CallerSchema,
  kind: LookupKindSchema,
  version: z.string().nullable(),
  asked: z.string(),
  exitCode: z.number().int().nullable(),
  httpStatus: z.number().int().nullable(),
  stdout: z.string().nullable(),
  stderr: z.string().nullable(),
  body: z.string().nullable(),
  hidden: z.array(z.object({
    in: z.enum(["stdout", "stderr", "body"]),
    line: z.number().int(),
    kind: z.enum([
      "secret",
      "signature",
      "email",
      "author",
      "account",
      "temporary-folder",
      "home-folder",
      "computer-name",
    ]),
  })),
  failure: FailureSchema.nullable(),
});
/** One lookup. */
export type Lookup = z.infer<typeof LookupSchema>;

const ThreeSchema = z.object({
  listed: AnswerSchema,
  readable: AnswerSchema,
  pullable: AnswerSchema,
});

/** The answers for one version. */
export const VersionSchema = z.object({
  version: z.string(),
  yanked: AnswerSchema,
  yankReason: z.string().nullable(),
  signedIn: ThreeSchema,
  signedOut: ThreeSchema,
});

/** One extension: its answers, each version's, and every lookup made. */
export const ItemSchema = z.object({
  name: z.string(),
  extension: z.object({
    signedIn: z.object({
      listed: AnswerSchema,
      readable: AnswerSchema,
      visibility: z.enum(["public", "private", "not-visible", "unknown"]),
    }),
    signedOut: z.object({
      listed: AnswerSchema,
      readable: AnswerSchema,
      private: AnswerSchema,
    }),
  }),
  versions: z.array(VersionSchema),
  lookups: z.array(LookupSchema),
});
/** One extension's part of the result. */
export type Item = z.infer<typeof ItemSchema>;

/** What `run` returns: the result without its arguments and time. */
export const BodySchema = z.object({
  registry: z.string(),
  signedIn: z.object({
    available: z.boolean(),
    failure: FailureSchema.nullable(),
  }),
  items: z.array(ItemSchema),
  counts: z.object({
    extensions: z.number().int(),
    versions: z.number().int(),
    lookups: z.number().int(),
    failedLookups: z.number().int(),
  }),
  failures: z.array(z.object({
    name: z.string(),
    caller: CallerSchema,
    lookup: LookupKindSchema,
    version: z.string().nullable(),
    kind: z.enum(FAILURE_KINDS),
    reason: z.string(),
  })),
  summary: z.array(z.string()),
});
/** What `run` returns. */
export type Body = z.infer<typeof BodySchema>;

/**
 * One run's result. One dated result stored per run. For each extension: every
 * lookup made, with the caller (signed in or signed out), what was asked, the
 * exit code or HTTP status and the reply as the registry gave it, with only
 * secrets, the download link's signature, email addresses, home-folder paths,
 * this computer's name, the signed-in account's own names and author names
 * replaced by a marked placeholder, each replacement listed by where it was.
 * Then one line per version: whether it is yanked, and for each kind of caller
 * whether it is listed, readable and pullable (yes, no, or unknown where no
 * lookup for that caller answers it), with the version's yank reason when there
 * is one. Counts of extensions, versions and lookups, and any lookup that
 * failed for a reason other than the answer itself (swamp not signed in, the
 * registry unreachable, a time-out).
 */
export const ResultSchema = BodySchema.extend({
  args: RunArgsSchema,
  ranAt: z.iso.datetime(),
});
/** One run's result, as written to the result resource. */
export type Result = z.infer<typeof ResultSchema>;

/** What `run` reads from outside. Tests swap these. */
export const io = {
  /** Runs swamp. */
  runSwamp: realSwamp as RunSwamp,
  /** Asks the registry's web API. */
  fetchRegistry: realFetch as FetchRegistry,
  /** The environment swamp's own sign-in comes from. */
  env: (): Record<string, string> => Deno.env.toObject(),
  /** The folder `run` started in, for relative sign-in paths. */
  cwd: (): string => Deno.cwd(),
  /** This computer's name, to hide. */
  hostname: (): string => {
    try {
      return Deno.hostname();
    } catch {
      return "";
    }
  },
  /** Makes the throwaway folder. */
  makeTempDir: (): Promise<string> =>
    Deno.makeTempDir({ prefix: "registry-exposure-" }),
  /** Reads SWAMP_API_KEY_FILE, only to hide its value. */
  readTextFile: (path: string): Promise<string> => Deno.readTextFile(path),
  /** The time limit of one swamp command. */
  timeoutMs: 30_000,
  /** The time limit of one pull. */
  pullTimeoutMs: 60_000,
};

/** The most pages of a search or a version list read. */
const MAX_PAGES = 5;

/** `true`, `false`, or `null` for no answer. */
type Answer3 = boolean | null;

interface Paged {
  /** Every page up to meta.total was read without a failure. */
  complete: boolean;
  /** The extension was not found (a 404). */
  absent: boolean;
  // deno-lint-ignore no-explicit-any
  rows: any[];
}

interface State {
  wanted: Wanted;
  lookups: Lookup[];
  inSearch: Paged | null;
  inInfo: Reading | null;
  inVisibility: Reading | null;
  outSearch: Paged | null;
  outInfo: Reading | null;
  outVersions: Paged | null;
  versions: string[];
  outVersion: Map<string, Reading>;
  outChecksum: Map<string, Reading>;
  inPull: Map<string, Reading>;
}

/** A reading's yes or no; null for a failure or no lookup. */
const okOf = (r: Reading | null | undefined): Answer3 =>
  !r || r.state === "failure" ? null : r.state === "ok";

async function probe(args: RunArgs, hidden: { text: (s: string) => string }) {
  const wanted = parseExtensions(args.extensions);
  const env = io.env();
  const host = io.hostname();
  const early = {
    secrets: [env.SWAMP_API_KEY, env.SWAMP_SIGNIN_TOKEN].filter(
      (s): s is string => typeof s === "string",
    ),
    keepWords: [...typedWords(wanted), ...wanted.map((w) => w.name)],
    homes: env.HOME ? [env.HOME] : [],
    hostnames: host ? [host, host.split(".")[0]] : [],
  };
  hidden.text = makeHider({
    ...early,
    accountWords: [],
    tempDirs: env.TMPDIR ? [env.TMPDIR] : [],
  }).hideText;
  const dir = await io.makeTempDir();
  try {
    if (Deno.build.os !== "windows") await Deno.chmod(dir, 0o700);
    let real = dir;
    try {
      real = await Deno.realPath(dir);
    } catch { /* the folder as made */ }
    const swampEnv = childEnv(env, io.cwd(), dir);
    const secrets = [...early.secrets];
    if (swampEnv.SWAMP_API_KEY_FILE) {
      try {
        secrets.push(await io.readTextFile(swampEnv.SWAMP_API_KEY_FILE));
      } catch { /* swamp says what is wrong with it */ }
    }
    const base = {
      ...early,
      secrets,
      tempDirs: [dir, real, env.TMPDIR ?? ""].filter((d) => d !== ""),
    };
    let hider = makeHider({ ...base, accountWords: [] });
    hidden.text = hider.hideText;

    // whoami: the account's names, held only to hide them.
    const who = readWhoami(
      await io.runSwamp(commands.whoami(), {
        cwd: dir,
        env: swampEnv,
        timeoutMs: io.timeoutMs,
      }),
    );
    let inFailure: { kind: FailureKind; reason: string } | null = null;
    if ("kind" in who) {
      inFailure = { kind: who.kind, reason: REASONS[who.kind] };
    } else {
      hider = makeHider({ ...base, accountWords: who.words });
      hidden.text = hider.hideText;
    }
    const available = inFailure === null;
    let inStopped = !available;
    let outStopped = false;
    let outRequests = 0;

    const keep = (
      s: State,
      lookup: Omit<Lookup, "stdout" | "stderr" | "body" | "hidden">,
      texts: { stdout?: string; stderr?: string; body?: string },
    ) => {
      const out: Lookup = {
        ...lookup,
        stdout: null,
        stderr: null,
        body: null,
        hidden: [],
      };
      for (const where of ["stdout", "stderr", "body"] as const) {
        const t = texts[where];
        if (t === undefined) continue;
        const h = hider.hide(t);
        out[where] = h.text;
        out.hidden.push(
          ...h.hidden.map((x: HiddenAt) => ({ in: where, ...x })),
        );
      }
      s.lookups.push(out);
    };

    const web = async (
      s: State,
      kind: LookupKind,
      version: string | null,
      url: string,
    ): Promise<Reading | null> => {
      if (outStopped) return null;
      const reply = await io.fetchRegistry(url);
      const reading = readWeb(kind, reply);
      const failure = reading.state === "failure"
        ? { kind: reading.kind, reason: REASONS[reading.kind] }
        : null;
      keep(s, {
        caller: "signed-out",
        kind,
        version,
        asked: `GET ${url}`,
        exitCode: null,
        httpStatus: "status" in reply ? reply.status : null,
        failure,
      }, "status" in reply ? { body: reply.body } : {});
      if (
        failure &&
        (failure.kind === "rate-limited" ||
          (failure.kind === "unreachable" && outRequests === 0))
      ) {
        outStopped = true;
      }
      outRequests++;
      return reading;
    };

    const swamp = async (
      s: State,
      kind: LookupKind,
      version: string | null,
      argv: string[],
      timeoutMs = io.timeoutMs,
    ): Promise<Reading | null> => {
      if (inStopped) return null;
      const reply = await io.runSwamp(argv, {
        cwd: dir,
        env: swampEnv,
        timeoutMs,
      });
      const reading = readSwamp(kind, reply);
      const failure = reading.state === "failure"
        ? { kind: reading.kind, reason: REASONS[reading.kind] }
        : null;
      keep(s, {
        caller: "signed-in",
        kind,
        version,
        asked: `swamp ${argv.join(" ").split(dir).join("(throwaway folder)")}`,
        exitCode: reply.code,
        httpStatus: null,
        failure,
      }, { stdout: reply.stdout, stderr: reply.stderr });
      if (
        failure &&
        (failure.kind === "not-signed-in" || failure.kind === "no-swamp")
      ) {
        inStopped = true;
        inFailure ??= failure;
      }
      return reading;
    };

    const paged = async (
      ask: (page: number) => Promise<Reading | null>,
      key: "extensions" | "versions",
      name: string | null,
    ): Promise<Paged | null> => {
      const rows: unknown[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await ask(page);
        if (!r || r.state === "failure") {
          return page === 1 ? null : { complete: false, absent: false, rows };
        }
        if (r.state === "absent") return { complete: true, absent: true, rows };
        rows.push(...r.json[key]);
        const total = r.json.meta.total as number;
        const found = name !== null &&
          // deno-lint-ignore no-explicit-any
          rows.some((x: any) => x?.name === name);
        if (rows.length >= total || found) {
          return { complete: true, absent: false, rows };
        }
        // An empty page short of its total: the rest can't be read.
        if (r.json[key].length === 0) {
          return { complete: false, absent: false, rows };
        }
      }
      return { complete: false, absent: false, rows };
    };

    const states: State[] = wanted.map((w) => ({
      wanted: w,
      lookups: [],
      inSearch: null,
      inInfo: null,
      inVisibility: null,
      outSearch: null,
      outInfo: null,
      outVersions: null,
      versions: [],
      outVersion: new Map(),
      outChecksum: new Map(),
      inPull: new Map(),
    }));

    // The extension and its version list, both halves.
    for (const s of states) {
      const { name, shortName, collective } = s.wanted;
      s.inSearch = await paged(
        (p) =>
          swamp(s, "search", null, commands.search(shortName, collective, p)),
        "extensions",
        name,
      );
      s.inInfo = await swamp(s, "info", null, commands.info(name));
      s.inVisibility = await swamp(
        s,
        "visibility",
        null,
        commands.visibility(name),
      );
      s.outSearch = await paged(
        (p) => web(s, "search", null, urls.search(shortName, collective, p)),
        "extensions",
        name,
      );
      s.outInfo = await web(s, "info", null, urls.extension(name));
      s.outVersions = await paged(
        (p) => web(s, "versions", null, urls.versions(name, p)),
        "versions",
        null,
      );
    }

    // Which versions, and the cap, before any version is read or pulled.
    for (const s of states) {
      if (s.wanted.versions) {
        s.versions = [...s.wanted.versions];
        continue;
      }
      const set = new Set<string>();
      for (const row of s.outVersions?.rows ?? []) {
        if (typeof row?.version === "string") set.add(row.version);
      }
      for (const r of [s.outInfo, s.inInfo]) {
        if (r?.state === "ok" && typeof r.json.latestVersion === "string") {
          set.add(r.json.latestVersion);
        }
      }
      s.versions = [...set].filter((v) => VERSION.test(v))
        .sort(newestFirst);
    }
    checkVersionCount(states.reduce((n, s) => n + s.versions.length, 0));

    // Each version: read and checksum signed out, a pull signed in.
    let pulls = 0;
    for (const s of states) {
      const { name } = s.wanted;
      for (const v of s.versions) {
        const read = await web(s, "version", v, urls.version(name, v));
        if (read) s.outVersion.set(v, read);
        const sum = await web(s, "pull-check", v, urls.checksum(name, v));
        if (sum) s.outChecksum.set(v, sum);
        if (!inStopped) {
          const repo = `${dir}/pull-${++pulls}`;
          await Deno.mkdir(repo);
          await Deno.writeTextFile(
            `${repo}/.swamp.yaml`,
            `repoId: ${crypto.randomUUID()}\n`,
          );
          const pull = await swamp(
            s,
            "pull-check",
            v,
            commands.pull(name, v, repo),
            io.pullTimeoutMs,
          );
          if (pull) s.inPull.set(v, pull);
        }
      }
    }

    return {
      states,
      signedIn: { available, failure: inFailure },
      hideText: hider.hideText,
    };
  } finally {
    await Deno.remove(dir, { recursive: true }).catch(() => {});
  }
}

function listedBySearch(p: Paged | null, name: string): {
  // deno-lint-ignore no-explicit-any
  row: any;
  answer: Answer3;
} {
  if (!p) return { row: null, answer: null };
  // deno-lint-ignore no-explicit-any
  const row = p.rows.find((x: any) => x?.name === name) ?? null;
  if (row) return { row, answer: true };
  return { row: null, answer: p.complete ? false : null };
}

function answersFor(s: State, hideText: (t: string) => string): Item {
  const { name } = s.wanted;
  const inSearch = listedBySearch(s.inSearch, name);
  const outSearch = listedBySearch(s.outSearch, name);
  const latestIn = s.inInfo?.state === "ok"
    ? s.inInfo.json.latestVersion
    : null;
  const vis = s.inVisibility;
  const outInfo = s.outInfo;
  // deno-lint-ignore no-explicit-any
  const listRows = new Map<string, any>();
  for (const row of s.outVersions?.rows ?? []) {
    if (typeof row?.version === "string") listRows.set(row.version, row);
  }
  const versions = s.versions.map((v) => {
    const read = s.outVersion.get(v);
    const sum = s.outChecksum.get(v);
    const pull = s.inPull.get(v);
    const row = listRows.get(v);
    // Yanked if any lookup says so; not yanked only if one that would say
    // says it isn't and none says it is.
    const says: Array<{ yanked: boolean; reason: string | null }> = [];
    if (read?.state === "ok") {
      says.push({
        yanked: read.json.version.yankedAt != null,
        reason: read.json.version.yankReason ?? null,
      });
    }
    if (row) {
      says.push({
        yanked: row.yankedAt != null,
        reason: row.yankReason ?? null,
      });
    }
    for (const r of [sum, pull]) {
      if (r?.state === "absent" && r.yanked != null) {
        says.push({ yanked: true, reason: r.yanked || null });
      }
    }
    const yes = says.filter((x) => x.yanked);
    const yanked: Answer3 = yes.length > 0
      ? true
      : says.length > 0
      ? false
      : null;
    const reason = yes.find((x) => x.reason)?.reason ?? null;
    let outListed: Answer3 = null;
    if (s.outVersions?.absent) outListed = false;
    else if (row) outListed = true;
    else if (s.outVersions?.complete) outListed = false;
    let inListed: Answer3 = null;
    if (inSearch.answer === false) inListed = false;
    else if (inSearch.row && inSearch.row.latestVersion === v) inListed = true;
    let inReadable: Answer3 = null;
    if (s.inInfo?.state === "absent") inReadable = false;
    else if (latestIn === v) inReadable = true;
    return {
      version: v,
      yanked: answer(yanked),
      yankReason: reason === null ? null : hideText(String(reason)),
      signedIn: {
        listed: answer(inListed),
        readable: answer(inReadable),
        pullable: answer(okOf(pull)),
      },
      signedOut: {
        listed: answer(outListed),
        readable: answer(okOf(read)),
        pullable: answer(okOf(sum)),
      },
    };
  });
  return {
    name,
    extension: {
      signedIn: {
        listed: answer(inSearch.answer),
        readable: answer(okOf(s.inInfo)),
        visibility: vis?.state === "ok"
          ? (vis.json.after === "private" ? "private" : "public")
          : vis?.state === "absent"
          ? "not-visible"
          : "unknown",
      },
      signedOut: {
        listed: answer(outSearch.answer),
        readable: answer(okOf(outInfo)),
        private: answer(
          outInfo?.state === "ok" && typeof outInfo.json.isPrivate === "boolean"
            ? outInfo.json.isPrivate
            : null,
        ),
      },
    },
    versions,
    lookups: s.lookups,
  };
}

function summaryLines(items: Item[]): string[] {
  const lines: string[] = [];
  for (const i of items) {
    if (i.versions.length === 0) {
      const e = i.extension;
      lines.push(
        `${i.name}: no versions found; signed in listed ${e.signedIn.listed}, readable ${e.signedIn.readable}; signed out listed ${e.signedOut.listed}, readable ${e.signedOut.readable}.`,
      );
    }
    for (const v of i.versions) {
      const y = v.yanked === "yes"
        ? "yanked"
        : v.yanked === "no"
        ? "not yanked"
        : "yank unknown";
      lines.push(
        `${i.name} ${v.version} ${y}: signed in listed ${v.signedIn.listed}, readable ${v.signedIn.readable}, pullable ${v.signedIn.pullable}; signed out listed ${v.signedOut.listed}, readable ${v.signedOut.readable}, pullable ${v.signedOut.pullable}.`,
      );
    }
  }
  return lines;
}

/**
 * For a list of swamp extensions, each optionally with versions, run read-only
 * registry lookups (search, info, version listing and a pull check) once as the
 * signed-in swamp user on this computer and once signed out with no credential,
 * store each lookup's reply and exit code, and report for each version whether
 * each kind of caller can still list, read or pull it; it yanks, publishes and
 * changes nothing, and pull checks use a throwaway folder that is always
 * deleted.
 *
 * Refuses, before any lookup, an input it can't read, and, before any version
 * is read or pulled, a run of more than 50 versions. Every message it throws
 * goes through the same hiding as the replies.
 */
export async function run(
  args: RunArgs,
  _settings: GlobalArgs,
): Promise<Body> {
  const hidden = { text: (s: string) => s };
  let probed;
  try {
    probed = await probe(args, hidden);
  } catch (e) {
    if (e instanceof InputError) throw e;
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(
      `registry-exposure could not finish: ${hidden.text(message)}`,
    );
  }
  const items = probed.states.map((s) => answersFor(s, probed.hideText));
  const failures = items.flatMap((i) =>
    i.lookups.filter((l) => l.failure).map((l) => ({
      name: i.name,
      caller: l.caller,
      lookup: l.kind,
      version: l.version,
      kind: l.failure!.kind,
      reason: l.failure!.reason,
    }))
  );
  return {
    registry: REGISTRY,
    signedIn: probed.signedIn,
    items,
    counts: {
      extensions: items.length,
      versions: items.reduce((n, i) => n + i.versions.length, 0),
      lookups: items.reduce((n, i) => n + i.lookups.length, 0),
      failedLookups: failures.length,
    },
    failures,
    summary: summaryLines(items),
  };
}

/** What the run method calls. Tests swap `run` here to check the wiring without the real behaviour. */
export const behaviour = { run };

interface MethodContext {
  globalArgs: GlobalArgs;
  logger?: {
    info: (message: string, props: Record<string, unknown>) => void;
    warn: (message: string, props: Record<string, unknown>) => void;
  };
  writeResource: (
    specName: string,
    name: string,
    data: Record<string, unknown>,
  ) => Promise<{ name: string }>;
}

/** The `@puddleworks/registry-exposure` model: one `run` method that writes one result. */
export const model = {
  type: "@puddleworks/registry-exposure",
  version: "2026.12.29.1",
  globalArguments: GlobalArgsSchema,
  resources: {
    result: {
      description:
        "One dated result stored per run. For each extension: every lookup " +
        "made, with the caller (signed in or signed out), what was asked, " +
        "the exit code or HTTP status and the reply as the registry gave " +
        "it, with only secrets, the download link's signature, email " +
        "addresses, home-folder paths, this computer's name, the signed-in " +
        "account's own names and author names replaced by a marked " +
        "placeholder, each replacement listed by where it was. Then one " +
        "line per version: whether it is yanked, and for each kind of " +
        "caller whether it is listed, readable and pullable (yes, no, or " +
        "unknown where no lookup for that caller answers it), with the " +
        "version's yank reason when there is one. Counts of extensions, " +
        "versions and lookups, and any lookup that failed for a reason " +
        "other than the answer itself (swamp not signed in, the registry " +
        "unreachable, a time-out).",
      schema: ResultSchema,
      lifetime: "infinite" as const,
      garbageCollection: 20,
    },
  },
  methods: {
    run: {
      description:
        "For a list of swamp extensions, each optionally with versions, run " +
        "read-only registry lookups (search, info, version listing and a " +
        "pull check) once as the signed-in swamp user on this computer and " +
        "once signed out with no credential, store each lookup's reply and " +
        "exit code, and report for each version whether each kind of caller " +
        "can still list, read or pull it; it yanks, publishes and changes " +
        "nothing, and pull checks use a throwaway folder that is always " +
        "deleted.",
      arguments: RunArgsSchema,
      execute: async (args: RunArgs, context: MethodContext) => {
        const body = await behaviour.run(args, context.globalArgs);
        const result: Result = {
          args,
          ranAt: new Date().toISOString(),
          ...body,
        };
        context.logger?.info(
          "{extensions} extensions, {versions} versions, {lookups} lookups, {failed} failed",
          {
            extensions: body.counts.extensions,
            versions: body.counts.versions,
            lookups: body.counts.lookups,
            failed: body.counts.failedLookups,
          },
        );
        for (const f of body.failures) {
          context.logger?.warn("{name} {caller} {lookup}: {kind}", {
            name: f.name,
            caller: f.caller,
            lookup: f.lookup,
            kind: f.kind,
          });
        }
        const handle = await context.writeResource("result", "result", result);
        return { dataHandles: [handle] };
      },
    },
  },
};
