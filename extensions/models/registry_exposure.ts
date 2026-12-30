/**
 * @puddleworks/registry-exposure — Probe registry replies and exposure
 *
 * For a list of swamp extensions, each optionally with versions, run read-only
 * registry lookups (search, info, version listing and a pull check) once as the
 * signed-in swamp user on this computer and once signed out with no credential,
 * store for each lookup only its kind, the caller, the extension and version
 * asked about, the exit code and an outcome from a fixed list, never reply
 * text, and report for each version whether each kind of caller can still
 * list, read or pull it; it yanks, publishes and changes nothing, and pull
 * checks use a throwaway folder that is always deleted.
 *
 * Output: One dated result stored per run. For each extension: whether it is
 * yanked or deprecated, signed in and signed out whether it is listed and
 * readable, and every lookup made, as its kind, the caller (signed in or signed
 * out), the extension and version asked about, the exit code, an outcome
 * (found, not found, denied, yanked, deprecated, error) and, for a failed one,
 * an error category (not found, denied, network, timeout, other); no reply
 * text. Then one line per version: whether it is yanked or deprecated
 * (deprecation is the extension's), and for each kind of caller whether it is
 * listed, readable and pullable (yes, no, or unknown where no lookup for that
 * caller answers it). A name or version that does not match the registry's
 * pattern is stored as (other name). Counts of extensions, versions and
 * lookups, and the failed lookups with their categories.
 *
 * Out of scope:
 * - Yanking, publishing or changing visibility
 * - Installing anything into a real swamp repo; pull checks use a throwaway
 * folder
 * - Storing any reply, error message or command output as text, whole or in
 * part; the raw reply is held in memory only for the run and discarded
 *
 * The signed-in half is swamp itself, with this computer's own sign-in; swamp
 * refuses to run signed out, so the signed-out half asks the registry's public
 * web API with no credential. A pull check of a version that can be pulled
 * adds 1 to its pull count on the registry (793-1 A); nothing else changes.
 * Each reply is read in memory into the fixed fields below and dropped; every
 * stored, logged or thrown value is checked by `assertSafe` (ADR 0005).
 *
 * @module
 */
import { z } from "npm:zod@4";
import {
  checkVersionCount,
  InputError,
  parseExtensions,
  VERSION,
  type Wanted,
} from "./_lib/names.ts";
import { type FetchRegistry, realFetch, urls } from "./_lib/signed_out.ts";
import {
  childEnv,
  commands,
  realSwamp,
  type RunSwamp,
} from "./_lib/signed_in.ts";
import {
  answer,
  type LookupKind,
  newestFirst,
  type Reading,
  readSwamp,
  readWeb,
  readWhoami,
} from "./_lib/summary.ts";
import {
  ANSWERS,
  assertSafe,
  CALLERS,
  categoryOf,
  type ErrorCategory,
  ERRORS,
  extensionLine,
  KINDS,
  OTHER_NAME,
  type Outcome,
  OUTCOMES,
  REGISTRY_URL,
  safeName,
  safeVersion,
  UnsafeValueError,
  versionLine,
} from "./_lib/safe.ts";

/** Settings fixed once per model instance by the builder, not the person running it. */
export const GlobalArgsSchema = z.object({});
/** Settings, as the method receives them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/** The run method's arguments. */
export const RunArgsSchema = z.object({
  extensions: z.string().min(1).describe(
    "The extensions to check, separated by commas, spaces or new lines, each as @collective/name, or @collective/name@VERSION to check only that version (repeat the name for more than one). With no version, every version the registry lists is checked, and the latest.",
  ),
});
/** The run method's arguments, as received. */
export type RunArgs = z.infer<typeof RunArgsSchema>;

const AnswerSchema = z.enum(ANSWERS);
const ErrorSchema = z.enum(ERRORS);
const CallerSchema = z.enum(CALLERS);
const LookupKindSchema = z.enum(KINDS);

/** One lookup: its fixed fields, and nothing else from the reply (AC2). */
export const LookupSchema = z.strictObject({
  caller: CallerSchema,
  kind: LookupKindSchema,
  extension: z.string(),
  version: z.string().nullable(),
  exitCode: z.number().int().nullable(),
  outcome: z.enum(OUTCOMES),
  error: ErrorSchema.nullable(),
});
/** One lookup. */
export type Lookup = z.infer<typeof LookupSchema>;

const ThreeSchema = z.strictObject({
  listed: AnswerSchema,
  readable: AnswerSchema,
  pullable: AnswerSchema,
});
const TwoSchema = z.strictObject({
  listed: AnswerSchema,
  readable: AnswerSchema,
});

/** One version's answers. */
export const VersionSchema = z.strictObject({
  version: z.string(),
  yanked: AnswerSchema,
  deprecated: AnswerSchema,
  signedIn: ThreeSchema,
  signedOut: ThreeSchema,
});

/** One extension's answers and lookups. */
export const ItemSchema = z.strictObject({
  name: z.string(),
  extension: z.strictObject({
    yanked: AnswerSchema,
    deprecated: AnswerSchema,
    signedIn: TwoSchema,
    signedOut: TwoSchema,
  }),
  versions: z.array(VersionSchema),
  lookups: z.array(LookupSchema),
});
/** One extension's answers and lookups. */
export type Item = z.infer<typeof ItemSchema>;

/** What `run` returns: the result but for its arguments and time. */
export const BodySchema = z.strictObject({
  registry: z.string(),
  signedIn: z.strictObject({
    available: z.boolean(),
    error: ErrorSchema.nullable(),
  }),
  items: z.array(ItemSchema),
  counts: z.strictObject({
    extensions: z.number().int(),
    versions: z.number().int(),
    lookups: z.number().int(),
    failedLookups: z.number().int(),
  }),
  failures: z.array(z.strictObject({
    extension: z.string(),
    caller: CallerSchema,
    lookup: LookupKindSchema,
    version: z.string().nullable(),
    error: ErrorSchema,
  })),
  summary: z.array(z.string()),
});
/** What `run` returns. */
export type Body = z.infer<typeof BodySchema>;

/**
 * One run's result. One dated result stored per run. For each extension:
 * whether it is yanked or deprecated, signed in and signed out whether it is
 * listed and readable, and every lookup made, as its kind, the caller (signed
 * in or signed out), the extension and version asked about, the exit code, an
 * outcome (found, not found, denied, yanked, deprecated, error) and, for a
 * failed one, an error category (not found, denied, network, timeout, other);
 * no reply text. Then one line per version: whether it is yanked or deprecated
 * (deprecation is the extension's), and for each kind of caller whether it is
 * listed, readable and pullable (yes, no, or unknown where no lookup for that
 * caller answers it). A name or version that does not match the registry's
 * pattern is stored as (other name). Counts of extensions, versions and
 * lookups, and the failed lookups with their categories.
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
  /** Makes the throwaway folder. */
  makeTempDir: (): Promise<string> =>
    Deno.makeTempDir({ prefix: "registry-exposure-" }),
  /** The time limit of one swamp command. */
  timeoutMs: 30_000,
  /** The time limit of one pull. */
  pullTimeoutMs: 60_000,
};

/** The most pages of a search or a version list read. */
const MAX_PAGES = 5;

/** `true` yes, `false` no, `null` no answer. */
type Answer3 = boolean | null;

interface Paged {
  /** Every page up to meta.total was read without a failure. */
  complete: boolean;
  /** The extension was not found (a 404). */
  absent: boolean;
  /** A page answered 410 yanked. */
  yanked: boolean;
  // deno-lint-ignore no-explicit-any
  rows: any[];
}

interface State {
  wanted: Wanted;
  lookups: Lookup[];
  inSearch: Paged | null;
  inInfo: Reading | null;
  outSearch: Paged | null;
  outInfo: Reading | null;
  outVersions: Paged | null;
  versions: string[];
  /** For each distinct version text that is not CalVer: whether the list showed it. */
  others: boolean[];
  outVersion: Map<string, Reading>;
  outChecksum: Map<string, Reading>;
  inPull: Map<string, Reading>;
}

/** A reading's yes or no; null for a failure or no lookup. */
const okOf = (r: Reading | null | undefined): Answer3 =>
  !r || r.state === "failure" ? null : r.state === "ok";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A date field: set is yes, there and empty is no, missing is no answer. */
const dateField = (o: unknown, key: string): Answer3 =>
  isObj(o) && key in o ? o[key] != null : null;

/** Any yes wins; no needs a source that says no; otherwise unknown. */
const combine = (...says: Answer3[]): Answer3 =>
  says.includes(true) ? true : says.includes(false) ? false : null;

/** A lookup's outcome and error category, from what its reply says. */
function outcomeOf(
  kind: LookupKind,
  r: Reading,
  name: string,
): { outcome: Outcome; error: ErrorCategory | null } {
  if (r.state === "failure") {
    const error = categoryOf(r.kind);
    return { outcome: error === "denied" ? "denied" : "error", error };
  }
  if (r.state === "absent") return { outcome: "not found", error: null };
  if (r.state === "yanked") return { outcome: "yanked", error: null };
  const j = r.json;
  const yankedOrDeprecated = (y: Answer3): Outcome =>
    y === true
      ? "yanked"
      : dateField(j, "deprecatedAt") === true
      ? "deprecated"
      : "found";
  switch (kind) {
    case "search":
      return {
        // deno-lint-ignore no-explicit-any
        outcome: j.extensions.some((x: any) => x?.name === name)
          ? "found"
          : "not found",
        error: null,
      };
    case "info":
      return {
        outcome: yankedOrDeprecated(dateField(j, "yankedAt")),
        error: null,
      };
    case "version":
      return {
        outcome: yankedOrDeprecated(
          combine(dateField(j.version, "yankedAt"), dateField(j, "yankedAt")),
        ),
        error: null,
      };
    default:
      return { outcome: "found", error: null };
  }
}

/** The fixed warning for a throwaway folder that could not be deleted. */
export const LEFTOVER_WARNING =
  "the throwaway folder could not be deleted; it is left in the system's temporary folder, named registry-exposure- and some letters";

async function probe(args: RunArgs, warn?: (message: string) => void) {
  const wanted = parseExtensions(args.extensions);
  const env = io.env();
  const dir = await io.makeTempDir();
  try {
    if (Deno.build.os !== "windows") await Deno.chmod(dir, 0o700);
    const swampEnv = childEnv(env, io.cwd(), dir);

    // whoami: only whether swamp is signed in.
    const who = readWhoami(
      await io.runSwamp(commands.whoami(), {
        cwd: dir,
        env: swampEnv,
        timeoutMs: io.timeoutMs,
      }),
    );
    let inError: ErrorCategory | null = "kind" in who
      ? categoryOf(who.kind)
      : null;
    const available = inError === null;
    let inStopped = !available;
    let outStopped = false;
    let outRequests = 0;

    const keep = (
      s: State,
      caller: Lookup["caller"],
      kind: LookupKind,
      version: string | null,
      exitCode: number | null,
      reading: Reading,
    ) => {
      s.lookups.push({
        caller,
        kind,
        extension: safeName(s.wanted.name),
        version: version === null ? null : safeVersion(version),
        exitCode,
        ...outcomeOf(kind, reading, s.wanted.name),
      });
    };

    const web = async (
      s: State,
      kind: LookupKind,
      version: string | null,
      url: string,
    ): Promise<Reading | null> => {
      if (outStopped) return null;
      const reading = readWeb(kind, await io.fetchRegistry(url));
      keep(s, "signed-out", kind, version, null, reading);
      if (
        reading.state === "failure" &&
        (reading.kind === "rate-limited" ||
          (reading.kind === "unreachable" && outRequests === 0))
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
      keep(s, "signed-in", kind, version, reply.code, reading);
      if (
        reading.state === "failure" &&
        (reading.kind === "not-signed-in" || reading.kind === "no-swamp")
      ) {
        inStopped = true;
        inError ??= categoryOf(reading.kind);
      }
      return reading;
    };

    const paged = async (
      s: State,
      ask: (page: number) => Promise<Reading | null>,
      key: "extensions" | "versions",
      name: string | null,
    ): Promise<Paged | null> => {
      const rows: unknown[] = [];
      const cut = { complete: false, absent: false, yanked: false };
      // A list that stops short of its total with no failed page: the last
      // page's lookup is a failure (category other), so it is in failures.
      const stoppedShort = (): Paged => {
        const last = s.lookups.at(-1);
        if (last) {
          last.outcome = "error";
          last.error = "other";
        }
        return { ...cut, rows };
      };
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await ask(page);
        if (!r || r.state === "failure") {
          return page === 1 ? null : { ...cut, rows };
        }
        if (r.state === "yanked") return { ...cut, yanked: true, rows };
        if (r.state === "absent") {
          return { complete: true, absent: true, yanked: false, rows };
        }
        rows.push(...r.json[key]);
        const total = r.json.meta.total as number;
        const found = name !== null &&
          // deno-lint-ignore no-explicit-any
          rows.some((x: any) => x?.name === name);
        if (rows.length >= total || found) {
          return { complete: true, absent: false, yanked: false, rows };
        }
        // An empty page short of its total: the rest can't be read.
        if (r.json[key].length === 0) return stoppedShort();
      }
      return stoppedShort();
    };

    const states: State[] = wanted.map((w) => ({
      wanted: w,
      lookups: [],
      inSearch: null,
      inInfo: null,
      outSearch: null,
      outInfo: null,
      outVersions: null,
      versions: [],
      others: [],
      outVersion: new Map(),
      outChecksum: new Map(),
      inPull: new Map(),
    }));

    // The extension and its version list, both halves.
    for (const s of states) {
      const { name, shortName, collective } = s.wanted;
      s.inSearch = await paged(
        s,
        (p) =>
          swamp(s, "search", null, commands.search(shortName, collective, p)),
        "extensions",
        name,
      );
      s.inInfo = await swamp(s, "info", null, commands.info(name));
      s.outSearch = await paged(
        s,
        (p) => web(s, "search", null, urls.search(shortName, collective, p)),
        "extensions",
        name,
      );
      s.outInfo = await web(s, "info", null, urls.extension(name));
      s.outVersions = await paged(
        s,
        (p) => web(s, "versions", null, urls.versions(name, p)),
        "versions",
        null,
      );
    }

    // Which versions, and the cap, before any version is read or pulled. A
    // version that isn't CalVer is never looked up: its text can't go into a
    // URL or a command, and only whether the list showed it is kept.
    for (const s of states) {
      if (s.wanted.versions) {
        s.versions = [...s.wanted.versions];
        continue;
      }
      const good = new Set<string>();
      const bad = new Map<string, boolean>();
      const add = (v: unknown, inList: boolean) => {
        if (typeof v !== "string") return;
        if (VERSION.test(v)) good.add(v);
        else bad.set(v, (bad.get(v) ?? false) || inList);
      };
      for (const row of s.outVersions?.rows ?? []) add(row?.version, true);
      for (const r of [s.outInfo, s.inInfo]) {
        if (r?.state === "ok") add(r.json.latestVersion, false);
      }
      s.versions = [...good].sort(newestFirst);
      s.others = [...bad.values()];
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

    return { states, signedIn: { available, error: inError } };
  } finally {
    await Deno.remove(dir, { recursive: true }).catch(() =>
      warn?.(LEFTOVER_WARNING)
    );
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

const ok = (r: Reading | null | undefined) =>
  r?.state === "ok" ? r.json : undefined;

function answersFor(s: State): Item {
  const { name } = s.wanted;
  const inSearch = listedBySearch(s.inSearch, name);
  const outSearch = listedBySearch(s.outSearch, name);
  const latestIn = ok(s.inInfo)?.latestVersion ?? null;
  const reads = [...s.outVersion.values()].map(ok).filter(Boolean);

  // The extension's own yank and deprecation: its top-level fields.
  const extYanked = combine(
    dateField(ok(s.inInfo), "yankedAt"),
    dateField(ok(s.outInfo), "yankedAt"),
    s.inInfo?.state === "yanked" || s.outInfo?.state === "yanked" ||
      s.outVersions?.yanked === true
      ? true
      : null,
    ...reads.map((j) => dateField(j, "yankedAt")),
  );
  const extDeprecated = combine(
    dateField(ok(s.inInfo), "deprecatedAt"),
    dateField(ok(s.outInfo), "deprecatedAt"),
    ...reads.map((j) => dateField(j, "deprecatedAt")),
  );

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
    const yanked = combine(
      dateField(ok(read)?.version, "yankedAt"),
      dateField(row, "yankedAt"),
      ...[read, sum, pull].map((r) => r?.state === "yanked" ? true : null),
      extYanked === true ? true : null,
    );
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
      version: safeVersion(v),
      yanked: answer(yanked),
      deprecated: answer(extDeprecated),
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
  for (const inList of s.others) {
    versions.push({
      version: OTHER_NAME,
      yanked: answer(extYanked === true ? true : null),
      deprecated: answer(extDeprecated),
      signedIn: { listed: "unknown", readable: "unknown", pullable: "unknown" },
      signedOut: {
        listed: answer(inList ? true : null),
        readable: "unknown",
        pullable: "unknown",
      },
    });
  }
  return {
    name: safeName(name),
    extension: {
      yanked: answer(extYanked),
      deprecated: answer(extDeprecated),
      signedIn: {
        listed: answer(inSearch.answer),
        readable: answer(okOf(s.inInfo)),
      },
      signedOut: {
        listed: answer(outSearch.answer),
        readable: answer(okOf(s.outInfo)),
      },
    },
    versions,
    lookups: s.lookups,
  };
}

function summaryLines(items: Item[]): string[] {
  const lines: string[] = [];
  for (const i of items) {
    if (i.versions.length === 0) lines.push(extensionLine(i.name, i.extension));
    for (const v of i.versions) lines.push(versionLine(i.name, v));
  }
  return lines;
}

/**
 * For a list of swamp extensions, each optionally with versions, run read-only
 * registry lookups (search, info, version listing and a pull check) once as the
 * signed-in swamp user on this computer and once signed out with no credential,
 * store for each lookup only its kind, the caller, the extension and version
 * asked about, the exit code and an outcome from a fixed list, never reply
 * text, and report for each version whether each kind of caller can still
 * list, read or pull it; it yanks, publishes and changes nothing, and pull
 * checks use a throwaway folder that is always deleted.
 *
 * Refuses, before any lookup, an input it can't read, and, before any version
 * is read or pulled, a run of more than 50 versions. Every message it throws
 * is fixed text, or names an item by its position or a count.
 */
export async function run(
  args: RunArgs,
  _settings: GlobalArgs,
  warn?: (message: string) => void,
): Promise<Body> {
  let probed;
  try {
    probed = await probe(args, warn);
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new Error(
      "registry-exposure could not finish: something outside the lookups stopped it, and nothing was stored.",
    );
  }
  const items = probed.states.map(answersFor);
  const failures = items.flatMap((i) =>
    i.lookups.filter((l) => l.error !== null).map((l) => ({
      extension: l.extension,
      caller: l.caller,
      lookup: l.kind,
      version: l.version,
      error: l.error!,
    }))
  );
  const body: Body = {
    registry: REGISTRY_URL,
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
  assertSafe(body);
  return body;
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
  version: "2026.12.30.1",
  globalArguments: GlobalArgsSchema,
  resources: {
    result: {
      description:
        "One dated result stored per run. For each extension: whether it is " +
        "yanked or deprecated, signed in and signed out whether it is listed " +
        "and readable, and every lookup made, as its kind, the caller " +
        "(signed in or signed out), the extension and version asked about, " +
        "the exit code, an outcome (found, not found, denied, yanked, " +
        "deprecated, error) and, for a failed one, an error category (not " +
        "found, denied, network, timeout, other); no reply text. Then one " +
        "line per version: whether it is yanked or deprecated (deprecation " +
        "is the extension's), and for each kind of caller whether it is " +
        "listed, readable and pullable (yes, no, or unknown where no lookup " +
        "for that caller answers it). A name or version that does not match " +
        "the registry's pattern is stored as (other name). Counts of " +
        "extensions, versions and lookups, and the failed lookups with " +
        "their categories.",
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
        "once signed out with no credential, store for each lookup only its " +
        "kind, the caller, the extension and version asked about, the exit " +
        "code and an outcome from a fixed list, never reply text, and " +
        "report for each version whether each kind of caller can still " +
        "list, read or pull it; it yanks, publishes and changes nothing, " +
        "and pull checks use a throwaway folder that is always deleted.",
      arguments: RunArgsSchema,
      execute: async (args: RunArgs, context: MethodContext) => {
        const body = await behaviour.run(
          args,
          context.globalArgs,
          (message) => context.logger?.warn(message, {}),
        );
        const result: Result = {
          args,
          ranAt: new Date().toISOString(),
          ...body,
        };
        // Checked whole before any of it is logged or written.
        try {
          assertSafe(result);
        } catch (e) {
          if (e instanceof UnsafeValueError) throw e;
          throw new UnsafeValueError("the result");
        }
        context.logger?.info(
          "{extensions} extensions, {versions} versions, {lookups} lookups, {failed} failed",
          {
            extensions: result.counts.extensions,
            versions: result.counts.versions,
            lookups: result.counts.lookups,
            failed: result.counts.failedLookups,
          },
        );
        for (const f of result.failures) {
          context.logger?.warn("{extension} {caller} {lookup}: {error}", {
            extension: f.extension,
            caller: f.caller,
            lookup: f.lookup,
            error: f.error,
          });
        }
        const handle = await context.writeResource("result", "result", result);
        return { dataHandles: [handle] };
      },
    },
  },
};
