/**
 * Tests for @puddleworks/registry-exposure.
 *
 * Run with the "Test it" command in README.md.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { stub } from "jsr:@std/testing@1.0.21/mock";
import {
  behaviour,
  type GlobalArgs,
  model,
  ResultSchema,
  RunArgsSchema,
} from "./registry_exposure.ts";

/**
 * Values for the required inputs. A valid name: the run method refuses to
 * store any other text (ADR 0005).
 */
const REQUIRED = { extensions: "@example/widget" };

/**
 * Placeholders that only need to pass the schema: these tests stub `run`.
 * Tests of the real behaviour call `run` with working settings of their own.
 */
const SETTINGS: GlobalArgs = {};

Deno.test("model type matches the app spec", () => {
  assertEquals(model.type, "@puddleworks/registry-exposure");
});

Deno.test("run arguments are exactly the specification inputs", () => {
  assertEquals(Object.keys(RunArgsSchema.shape).sort(), ["extensions"]);
});

Deno.test("run arguments apply the specification defaults", () => {
  assertEquals(RunArgsSchema.parse(REQUIRED), { ...REQUIRED });
});

Deno.test("run arguments require extensions", () => {
  assertEquals(
    RunArgsSchema.safeParse({ ...REQUIRED, extensions: undefined }).success,
    false,
  );
});

Deno.test("run arguments reject values of the wrong type", () => {
  const wrong: Array<[string, unknown]> = [
    ["extensions", 1],
  ];
  for (const [name, value] of wrong) {
    assertEquals(
      RunArgsSchema.safeParse({ ...REQUIRED, [name]: value }).success,
      false,
      name,
    );
  }
});

Deno.test("run writes one result resource with the arguments it ran with", async () => {
  using runStub = stub(behaviour, "run", () =>
    Promise.resolve({
      registry: "https://swamp-club.com",
      signedIn: { available: false, error: null },
      items: [],
      counts: { extensions: 0, versions: 0, lookups: 0, failedLookups: 0 },
      failures: [],
      summary: [],
    }));
  const args = RunArgsSchema.parse(REQUIRED);
  const writes: Array<{ specName: string; data: Record<string, unknown> }> = [];
  const out = await model.methods.run.execute(args, {
    globalArgs: SETTINGS,
    writeResource: (specName, name, data) => {
      writes.push({ specName, data });
      return Promise.resolve({ name });
    },
  });
  assertEquals(out.dataHandles.length, 1);
  // The arguments and settings, and a way to log a fixed warning.
  assertEquals(runStub.calls[0].args.slice(0, 2), [args, SETTINGS]);
  assertEquals(typeof runStub.calls[0].args[2], "function");
  assertEquals(writes.length, 1);
  assertEquals(writes[0].specName, "result");
  assertEquals(writes[0].data.args, args);
  assertEquals(ResultSchema.safeParse(writes[0].data).success, true);
});
