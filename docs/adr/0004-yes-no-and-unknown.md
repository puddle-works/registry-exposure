# 0004. Yes, no and unknown

## Status

Accepted, 2026-12-29.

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
- At most 20 extensions and 50 versions a run, the versions counted after a bare
  name is expanded; over that, the run is refused before any version is read or
  pulled.

## Consequences

- `unknown` is common signed in for older versions, and says nothing more than
  that swamp can't tell.
- A large extension (one has 112 versions) needs its versions named.
