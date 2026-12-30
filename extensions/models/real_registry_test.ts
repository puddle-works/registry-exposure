/**
 * AC1 against the live registry, read-only: a version of
 * @puddleworks/repo-inventory that was yanked on 22 December 2026, so its pull
 * and its checksum add nothing to its pull count.
 *
 * It needs the network and swamp signed in on this computer. It is ignored in
 * CI, and when swamp is not on the PATH or not signed in; it runs on a
 * builder's computer, in readiness and in a reviewer's `make test`.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { run } from "./registry_exposure.ts";

const YANKED = "@puddleworks/repo-inventory@2026.12.22.1";

async function signedIn(): Promise<boolean> {
  if (Deno.env.get("CI")) return false;
  try {
    // swamp-quality-ignore deno-command: the live test asks only whether swamp is signed in, and prints nothing of its reply
    const out = await new Deno.Command("swamp", {
      args: ["auth", "whoami", "--json", "--no-telemetry"],
      stdin: "null",
      stdout: "piped",
      stderr: "null",
    }).output();
    if (out.code !== 0) return false;
    const j = JSON.parse(new TextDecoder().decode(out.stdout));
    return typeof j?.username === "string" && j.username !== "";
  } catch {
    return false;
  }
}

Deno.test({
  name:
    "AC1 (live): a yanked version is listed and readable signed out, and pullable by neither",
  ignore: !(await signedIn()),
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const body = await run({ extensions: YANKED }, {});
    assertEquals(body.signedIn.available, true);
    const [v] = body.items[0].versions;
    assertEquals(v.version, "2026.12.22.1");
    assertEquals(v.yanked, "yes");
    assertEquals(v.deprecated, "no");
    assertEquals(v.signedOut, {
      listed: "yes",
      readable: "yes",
      pullable: "no",
    });
    assertEquals(v.signedIn.pullable, "no");
    assertEquals(v.signedIn.listed, "unknown");
    assertEquals(body.failures, []);
  },
});
