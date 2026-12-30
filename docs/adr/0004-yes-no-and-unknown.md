# 0004. Yes, no and unknown

## Status

Accepted, 2026-12-29; yanked, deprecated and denied added 2026-12-30 (spec
version 2).

## Context

Each version gets listed, readable and pullable for each kind of caller. Not
every lookup can answer each of them, and a lookup can fail: a time-out, the
registry asking for fewer requests (429), a server error, or a 200 whose body
lacks the field it should have, which was seen under load. swamp has no command
that lists versions or reads one version: `search` and `info` speak only of the
latest.

## Decision

- Signed out: listed from the version list (`no` only when every page up to its
  total was read, within five pages, or the extension isn't there); readable
  from the version's own lookup; pullable from its checksum.
- Signed in: listed `yes` when the search found the extension with this latest
  version, `no` when a complete search didn't find it, else `unknown`; readable
  likewise from `info`; pullable from the pull.
- A search asks for the name's last part (`agentregistry` for
  `@swamp/aws/agentregistry`), since a search for a path finds nothing, and
  counts only a result whose name is the full name.
- Any reply that is not an answer is a failure of a fixed kind, never a `yes` or
  a `no`. Not signed in, no swamp, or a whoami that fails stops the signed-in
  half; the registry unreachable on the first request, or asking for fewer
  requests, stops the signed-out half. Lookups not made are not stored.
- A search or a version list that stops short of its own total with no page
  failing (five pages read, or an empty page before the end) is a failure too:
  its last page's lookup is stored as outcome `error`, category `other`, so it
  is in `failures` and a version it missed can't look as if it was never there.
- Yanked and deprecated, for the extension and each version: any source that
  says yes wins; `no` needs a source where the field was there and empty;
  otherwise `unknown` (a missing field is never `no`). The extension's own
  `yankedAt` and `deprecatedAt` are the top-level fields of `info` (either
  caller) and of a version read. A version is yanked when its own `yankedAt`
  says so, a version read, checksum or pull answers 410 yanked, or the whole
  extension is yanked.
- Deprecation is the extension's: the registry has `deprecatedAt` only at the
  top level, and `swamp extension deprecate` takes an extension, not a version.
  So every version shows its extension's `deprecated`.
- Denied (a 401 or 403, or swamp not signed in) is a failure: the answers it
  would have given are `unknown`, never `no`. The live registry answers 404, not
  403, for a missing or private extension, so a 403 is more likely a proxy than
  an answer. A denied page of the version list leaves the list incomplete.
- A version in the list, or a latest version, that isn't CalVer is one
  `(other name)` row for each different text; it is never looked up, so only
  signed-out listed (from the list) and the extension's yanked and deprecated
  can be known; it doesn't count to the cap, and none is added when the person
  named versions.
- At most 20 extensions and 50 versions a run, the versions counted after a bare
  name is expanded; over that, the run is refused before any version is read or
  pulled.

## Consequences

- `unknown` is common signed in for older versions, and says nothing more than
  that swamp can't tell.
- A large extension (one has 112 versions) needs its versions named.
