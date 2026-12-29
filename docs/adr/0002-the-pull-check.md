# 0002. A real pull signed in, the checksum signed out

## Status

Accepted, 2026-12-29 (the owner's choice 793-1 A).

## Context

Tried on the live registry, a signed-in `swamp extension pull` of a version that
can be pulled, and a signed-out request for a version's download, each add 1 to
the extension's public pull count. A request for a version's checksum, which a
pull asks first, counts nothing: it answers 200 for a version that can be
pulled, 410 for a yanked one and 404 for one that isn't there or isn't visible.
The other choices were real pulls both ways (2 counted per pullable version) and
no signed-in pull at all (nothing counted, and signed-in pullable always
unknown).

## Decision

Signed in, each version gets a real
`swamp extension pull NAME@VERSION
--repo-dir DIR --yes`, each into its own new
folder holding only a `.swamp.yaml` with a random `repoId`, inside the run's
throwaway folder. `swamp repo init` is never run, since it adds the folder to
the user's list of workspaces. Signed out, each version gets only the checksum
lookup; the download is never asked for.

## Consequences

- A version that can be pulled signed in adds 1 to its pull count on each run;
  the README says so. Nothing else on the registry changes.
- The throwaway folder, with every pull folder and swamp's own temporary files
  (TMPDIR points into it), is removed after every run.
- Signed-out pullable means "the registry would let a pull start", not that a
  whole archive was fetched.
