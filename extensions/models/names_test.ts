/**
 * Tests of the `extensions` input: what is accepted, what is refused before
 * any lookup, and the 50-version cap counted after a bare name is expanded.
 *
 * @module
 */
import { assertEquals, assertThrows } from "jsr:@std/assert@1.0.19";
import {
  checkVersionCount,
  InputError,
  MAX_VERSIONS,
  parseExtensions,
  typedWords,
} from "./_lib/names.ts";

Deno.test("a bare name means every version", () => {
  assertEquals(parseExtensions("@example/widget"), [{
    name: "@example/widget",
    collective: "example",
    parts: ["widget"],
    shortName: "widget",
    versions: null,
  }]);
});

Deno.test("names are split on commas, spaces and new lines", () => {
  const got = parseExtensions(
    " @example/widget@2026.01.01.1,\n@example/gadget\t@example/other ,",
  );
  assertEquals(got.map((w) => [w.name, w.versions]), [
    ["@example/widget", ["2026.01.01.1"]],
    ["@example/gadget", null],
    ["@example/other", null],
  ]);
});

Deno.test("a name of several parts is searched by its last part", () => {
  const [w] = parseExtensions("@swamp/aws/agentregistry");
  assertEquals(w.parts, ["aws", "agentregistry"]);
  assertEquals(w.shortName, "agentregistry");
  assertEquals(w.collective, "swamp");
});

Deno.test("a collective with an underscore is accepted", () => {
  const [w] = parseExtensions("@charmed_life/techdocs");
  assertEquals(w.collective, "charmed_life");
});

Deno.test("a repeated name merges its versions", () => {
  assertEquals(
    parseExtensions(
      "@example/widget@2026.01.01.1 @example/widget@2026.01.02.1 @example/widget@2026.01.01.1",
    ),
    [{
      name: "@example/widget",
      collective: "example",
      parts: ["widget"],
      shortName: "widget",
      versions: ["2026.01.01.1", "2026.01.02.1"],
    }],
  );
});

Deno.test("a name both bare and with versions means every version", () => {
  assertEquals(
    parseExtensions("@example/widget@2026.01.01.1 @example/widget")[0]
      .versions,
    null,
  );
  assertEquals(
    parseExtensions("@example/widget @example/widget@2026.01.01.1")[0]
      .versions,
    null,
  );
});

Deno.test("bad items are refused by position, never by their text", () => {
  const bad = [
    "-x",
    "@example/widget@-1",
    "example/widget",
    "@Example/widget",
    "@example/widget;rm",
    "@example/../widget",
    "@example/widget@",
    "@-example/widget",
    "@example/-widget",
    "@example/widget@1.0;x",
    "@example//widget",
    "@example/widget/",
  ];
  for (const item of bad) {
    const e = assertThrows(
      () => parseExtensions(`@example/fine ${item}`),
      InputError,
    );
    assertEquals(
      e.message.includes("item 2"),
      true,
      `${item}: ${e.message}`,
    );
    assertEquals(e.message.includes(item), false, item);
  }
});

Deno.test("a version that isn't YYYY.MM.DD.MICRO is refused, saying the form", () => {
  for (
    const v of ["0.0.0", "1.0.0", "2026.1.1.1", "2026.01.01", "2026.01.01.1-rc"]
  ) {
    const e = assertThrows(
      () => parseExtensions(`@example/widget@${v}`),
      InputError,
    );
    assertEquals(e.message.includes("YYYY.MM.DD.MICRO"), true, v);
  }
  assertEquals(
    parseExtensions("@example/widget@2026.01.01.12")[0].versions,
    ["2026.01.01.12"],
  );
});

Deno.test("an empty input is refused", () => {
  assertThrows(() => parseExtensions(""), InputError);
  assertThrows(() => parseExtensions(" ,\n "), InputError);
});

Deno.test("more than 20 extensions are refused", () => {
  const names = Array.from({ length: 21 }, (_, i) => `@example/w${i}`);
  assertThrows(() => parseExtensions(names.join(" ")), InputError, "20");
  assertEquals(parseExtensions(names.slice(0, 20).join(" ")).length, 20);
});

Deno.test("more than 50 named versions are refused", () => {
  const items = Array.from(
    { length: 51 },
    (_, i) => `@example/widget@2026.01.01.${i}`,
  );
  assertThrows(() => parseExtensions(items.join(" ")), InputError, "51");
  assertEquals(
    parseExtensions(items.slice(0, 50).join(" "))[0].versions?.length,
    50,
  );
});

Deno.test("the version cap counts after expansion and names the count", () => {
  checkVersionCount(MAX_VERSIONS);
  const e = assertThrows(() => checkVersionCount(112), InputError);
  assertEquals(e.message.includes("112"), true);
  assertEquals(e.message.includes("@collective/name@VERSION"), true);
});

Deno.test("typed words are each collective and name part, lower case", () => {
  assertEquals(
    typedWords(parseExtensions("@example/widget @swamp/aws/agentregistry")),
    ["example", "widget", "swamp", "aws", "agentregistry"],
  );
});
