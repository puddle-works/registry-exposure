/**
 * The `extensions` input: which extensions, and which of their versions, to
 * check. Every value is held to a narrow set of characters, so none can reach
 * swamp as an option or change a URL's path.
 *
 * @module
 */

/** An input that is refused; its message names the item by position only. */
export class InputError extends Error {
  /** @param message what is wrong, without the item's text */
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

/** One extension to check. */
export interface Wanted {
  /** The full name, `@collective/name`. */
  name: string;
  /** The collective, without its `@`. */
  collective: string;
  /** The name's `/`-separated parts after the collective. */
  parts: string[];
  /** The last part: what a registry search finds the extension by. */
  shortName: string;
  /** The versions to check, in the order given; null means every version. */
  versions: string[] | null;
}

/** The most extensions one run checks. */
export const MAX_EXTENSIONS = 20;
/** The most versions one run checks, counted after a bare name is expanded. */
export const MAX_VERSIONS = 50;

const COLLECTIVE = /^[a-z0-9][a-z0-9_-]*$/;
const PART = /^[a-z0-9][a-z0-9._-]*$/;
/** swamp's version form, YYYY.MM.DD.MICRO; swamp and the registry refuse any other. */
export const VERSION = /^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$/;

/** Reads the input into the extensions to check, or throws an InputError. */
export function parseExtensions(text: string): Wanted[] {
  const items = text.split(/[\s,]+/).filter((s) => s !== "");
  if (items.length === 0) {
    throw new InputError(
      "extensions is empty: give one or more names, such as @collective/name or @collective/name@VERSION.",
    );
  }
  const byName = new Map<string, Wanted & { all: boolean }>();
  items.forEach((item, i) => {
    const refuse = (why: string): never => {
      throw new InputError(
        `extensions, item ${
          i + 1
        }: ${why}; write each as @collective/name or @collective/name@VERSION.`,
      );
    };
    if (!item.startsWith("@")) refuse("it doesn't start with @");
    const at = item.indexOf("@", 1);
    const name = at === -1 ? item : item.slice(0, at);
    const version = at === -1 ? null : item.slice(at + 1);
    const [collective, ...parts] = name.slice(1).split("/");
    if (!COLLECTIVE.test(collective)) refuse("its collective isn't valid");
    if (parts.length === 0 || !parts.every((p) => PART.test(p))) {
      refuse("its name isn't valid");
    }
    if (version !== null && !VERSION.test(version)) {
      refuse(
        "its version isn't YYYY.MM.DD.MICRO, such as 2026.10.26.1",
      );
    }
    let w = byName.get(name);
    if (!w) {
      w = {
        name,
        collective,
        parts,
        shortName: parts[parts.length - 1],
        versions: [],
        all: false,
      };
      byName.set(name, w);
    }
    if (version === null) w.all = true;
    else if (!w.versions!.includes(version)) w.versions!.push(version);
  });
  if (byName.size > MAX_EXTENSIONS) {
    throw new InputError(
      `extensions names ${byName.size} extensions; one run checks at most ${MAX_EXTENSIONS}.`,
    );
  }
  const wanted = [...byName.values()].map(({ all, ...w }) => ({
    ...w,
    versions: all ? null : w.versions,
  }));
  const named = wanted.reduce((n, w) => n + (w.versions?.length ?? 0), 0);
  if (named > MAX_VERSIONS) checkVersionCount(named);
  return wanted;
}

/**
 * Refuses a run that would check more versions than the cap, counted after
 * a bare name is expanded, before any version is read or pulled.
 */
export function checkVersionCount(total: number): void {
  if (total > MAX_VERSIONS) {
    throw new InputError(
      `This run would check ${total} versions; one run checks at most ${MAX_VERSIONS}. Name the versions to check, as @collective/name@VERSION, and run it again. Nothing was pulled or stored.`,
    );
  }
}

/** Every collective and name part the person typed, in lower case. */
export function typedWords(wanted: Wanted[]): string[] {
  const words: string[] = [];
  for (const w of wanted) {
    for (const word of [w.collective, ...w.parts]) {
      const l = word.toLowerCase();
      if (!words.includes(l)) words.push(l);
    }
  }
  return words;
}
