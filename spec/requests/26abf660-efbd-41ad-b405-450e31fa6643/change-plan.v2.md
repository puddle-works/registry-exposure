# Change plan: registry-exposure, spec version 1 to 2

Request: http://127.0.0.1:3002/requests/26abf660-efbd-41ad-b405-450e31fa6643

Why it changed: Stored reply text could not be hidden reliably (code check rounds 6 to 9 each found a new case, three of them leaks made by the previous fix); store only fields known to be safe and never reply text.

## What changed

- desiredOutcome, changed: A read-only swamp behavior, @puddleworks/registry-exposure, that for a list of extensions runs registry lookups signed in and signed out, stores for each lookup only fields known to be safe (names, versions, exit codes and outcomes from a fixed list, never reply text), and reports for each version whether it can still be listed, read or pulled by each kind of caller, so withdrawn, yanked or newly public versions are easy to check. (was: A read-only swamp behavior, @puddleworks/registry-exposure, that for a list of extensions runs registry lookups signed in and signed out, stores each exact reply, and reports for each version whether it can still be listed, read or pulled by each kind of caller, so withdrawn, yanked or newly public versions are easy to check.)
- scope.in, added: For each lookup, a stored record of fields known to be safe only: the lookup kind, the caller kind (signed in or signed out), the extension name and version asked about, the exit code, and an outcome from a fixed list (found, not found, denied, yanked, deprecated, error)
- scope.in, added: From each reply, only these fields are kept: extension names and versions found, and for each version whether it is listed, yanked or deprecated, whether info returned it, and whether the pull succeeded; an extension or version name is kept only if it matches the registry naming pattern (@collective/name and CalVer), otherwise it is recorded as "(other name)"
- scope.in, added: When a lookup fails, its error is recorded only as one category from a fixed list (not found, denied, network, timeout, other), never as text
- scope.in, removed: The exact reply and exit code for each lookup
- scope.out, added: Storing any reply, error message or command output as text, whole or in part; the raw reply is held in memory only for the run and discarded
- constraints, added: Nothing stored or shown is free text from a reply: every stored value is a name matching the registry pattern, a version, a number, a yes or no, or a value from a fixed list
- constraints, removed: Records, findings and output hold no email addresses, home-folder paths, host names, account names or secret values
- acceptanceCriteria, changed: AC2: Each lookup stores its kind, caller kind, extension, version, exit code and outcome, and nothing else from the reply (was: AC2: Each lookup's exact reply and exit code is stored)
- acceptanceCriteria, changed: AC4: A test feeds replies and errors holding an email, a home-folder path, a host name, an account name and a token, and none of them appears in any stored result or output; a name that does not match the registry pattern is stored as "(other name)" (was: AC4: No sign-in value appears in output or stored results)
- acceptanceCriteria, added: AC5: A failed lookup stores only its error category from the fixed list, never the error text

## What it affects

- desiredOutcome: Check specification.purpose and output in spec/app-spec.json, and the app's CLAUDE.md and README, still match.
- scope.in: New work in scope needs code and tests; work taken out of scope needs its code and tests removed.
- scope.out: spec/app-spec.json's outOfScope now follows it. Anything it lists must not be in the app; anything it no longer lists may now be built.
- constraints: Check the code meets each constraint, and add tests where one can be tested.
- acceptanceCriteria: Write a test (or a manual check) for each added or changed criterion first, and drop the tests of a removed one. The acceptance map beside this request's outcome spec (acceptance.json) is rewritten in review.

## Every revision

- Agree with the user any change to inputs, settings, output or delivery in spec/app-spec.json; do not guess.
- Update the app's section of CLAUDE.md (purpose, inputs, settings, out of scope) and the README to match.
- Keep registry-exposure.app-definition.json, at the repo's root, in step with the app's settings: it lists each one and whether it is secret, ships in the package (the manifest's additionalFiles), and readiness checks it against the type. An app built before app definitions has none: write it as docs/contracts/app-definition.md in the Factory says, and list it in additionalFiles.
- Bump the manifest's version.
- Change the finished code only where this plan says; keep everything else as it is.
