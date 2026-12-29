/**
 * The signed-in half: swamp itself, with the sign-in already on this
 * computer. The sign-in stays with the swamp processes: this module never
 * reads a credential, it only passes swamp's own sign-in variables on.
 *
 * The only commands run are `auth whoami`, `extension search`,
 * `extension info`, `extension visibility` (never `--set`) and
 * `extension pull` into a folder inside the throwaway folder.
 *
 * @module
 */

/** The variables swamp reads for its own sign-in, passed on when set. */
export const SIGN_IN_VARS = [
  "SWAMP_CONFIG_DIR",
  "SWAMP_HOME",
  "XDG_CONFIG_HOME",
  "SWAMP_API_KEY",
  "SWAMP_API_KEY_FILE",
  "SWAMP_SIGNIN_TOKEN",
] as const;

/** Of those, the ones that hold a path, made absolute since the cwd changes. */
const PATH_VARS = new Set([
  "SWAMP_CONFIG_DIR",
  "SWAMP_HOME",
  "XDG_CONFIG_HOME",
  "SWAMP_API_KEY_FILE",
]);

function absolute(path: string, from: string): string {
  if (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) return path;
  return `${from.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
}

/**
 * The environment swamp runs with: PATH, HOME, TMPDIR set to the throwaway
 * folder (so swamp's own temporary files go with it), swamp's sign-in
 * variables when set, and telemetry off. Everything else is dropped:
 * SWAMP_CLUB_URL, a serve address, a serve token and SWAMP_REPO_DIR among
 * it, so both halves ask the same registry.
 */
export function childEnv(
  parent: Record<string, string>,
  startDir: string,
  throwaway: string,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "HOME"]) {
    if (parent[name] !== undefined) env[name] = parent[name];
  }
  env.TMPDIR = throwaway;
  for (const name of SIGN_IN_VARS) {
    const v = parent[name];
    if (v === undefined) continue;
    env[name] = PATH_VARS.has(name) && v !== "" ? absolute(v, startDir) : v;
  }
  env.SWAMP_NO_TELEMETRY = "1";
  return env;
}

const COMMON = ["--json", "--no-telemetry"];

/** The arguments of each command, exactly. */
export const commands = {
  /** Who swamp is signed in as; read only for the names to hide. */
  whoami: (): string[] => ["auth", "whoami", ...COMMON],
  /** One page of a search for a name's last part, within its collective. */
  search: (shortName: string, collective: string, page: number): string[] => [
    "extension",
    "search",
    shortName,
    "--collective",
    collective,
    "--per-page",
    "100",
    ...(page > 1 ? ["--page", String(page)] : []),
    ...COMMON,
  ],
  /** The extension. */
  info: (name: string): string[] => ["extension", "info", name, ...COMMON],
  /** Who can see it; read only, never `--set`. */
  visibility: (name: string): string[] => [
    "extension",
    "visibility",
    name,
    ...COMMON,
  ],
  /** A pull of one version into its own throwaway repo. */
  pull: (name: string, version: string, repoDir: string): string[] => [
    "extension",
    "pull",
    `${name}@${version}`,
    "--repo-dir",
    repoDir,
    "--yes",
    ...COMMON,
  ],
};

/** What a run of swamp gives back. */
export interface SwampReply {
  /** The exit code; -1 when it was stopped or did not start. */
  code: number;
  /** Standard output. */
  stdout: string;
  /** Standard error. */
  stderr: string;
  /** It ran past its time limit and was stopped. */
  timedOut?: boolean;
  /** There is no swamp on the PATH. */
  notFound?: boolean;
}

/** How one command is run. */
export interface RunOptions {
  /** The folder to run in: the throwaway folder. */
  cwd: string;
  /** The whole environment swamp gets. */
  env: Record<string, string>;
  /** Stop it after this long. */
  timeoutMs: number;
}

/** Runs swamp with these arguments. Tests give a fake. */
export type RunSwamp = (
  args: string[],
  opts: RunOptions,
) => Promise<SwampReply>;

/** Runs the real swamp, with a cleared environment and a time limit. */
export const realSwamp: RunSwamp = async (args, { cwd, env, timeoutMs }) => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    // swamp-quality-ignore deno-command: the signed-in half is swamp itself (auth whoami, extension search, info, visibility and pull into a throwaway repo); arguments are a list, never a shell line, and the environment is cleared
    const out = await new Deno.Command("swamp", {
      args,
      cwd,
      env,
      clearEnv: true,
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
      signal: stop.signal,
    }).output();
    const text = new TextDecoder();
    return {
      code: out.code,
      stdout: text.decode(out.stdout),
      stderr: text.decode(out.stderr),
      timedOut: stop.signal.aborted,
    };
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) {
      return { code: -1, stdout: "", stderr: "", notFound: true };
    }
    return { code: -1, stdout: "", stderr: "", timedOut: stop.signal.aborted };
  } finally {
    clearTimeout(timer);
  }
};
