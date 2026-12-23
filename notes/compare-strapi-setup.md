# strapi-configuration and strapi-setup: comparison

This note compares two skills that create a Strapi 5 project for a coding agent:

- **strapi-setup**: Emilie Ringwald's official skill in [strapi/skills#14](https://github.com/strapi/skills/pull/14), at commit `6ae55b2` (23 Dec 2026, after Mathilde's review).
- **strapi-configuration**: Paul's skill, at branch `update-strapi-5` of [PaulBratslavsky/strapi-configuration-skill](https://github.com/PaulBratslavsky/strapi-configuration-skill).

Both were checked against Strapi v5.68.0. The requirements that strapi-configuration took from #14 are in `requirements-from-strapi-setup.md`.

## The main difference

strapi-setup is written guidance. The agent reads the steps and the reference files, then writes every schema, route, seed and check itself. The result depends on what the agent writes.

strapi-configuration puts the exact parts in a script. The agent writes or picks a JSON template, and `scripts/strapi-config.mjs` checks it, writes the files, seeds the content and checks the API. The agent's own code is limited to the template.

## Feature by feature

| Feature | strapi-setup (#14) | strapi-configuration |
| --- | --- | --- |
| What it builds | Any Strapi 5 project the user asks for | A project for one kind of site: 4 presets, or a template written from the user's description |
| Files | `SKILL.md` (329 lines), 2 reference files (397 lines) | `SKILL.md`, one Node script (`strapi-config.mjs`), the seed module (`template-seed.ts`), 4 preset templates, 10 placeholder images |
| Needs to run | A shell and npx | A shell, npx and Node (for the script) |
| Check the folder first | Step 0: the agent reads `package.json` and follows a table | Step 0: `inspect` returns the state; same rules (Strapi 5: add; Strapi 4: stop; not empty: never delete) |
| Create the project and first admin | `create-strapi` with `--admin-email` and `STRAPI_INITIAL_ADMIN_PASSWORD`, generated password in `.env` | The same command and rules |
| Content model | The agent writes `schema.json` files from the examples in `content-modeling.md` | The agent picks a preset or writes a template; `apply` writes the files |
| Check the model before writing | No | `apply` rejects missing relation targets, unmatched `inversedBy`/`mappedBy`, seed fields that don't exist, relation targets seeded too late, `findOne` on a single type, and permissions for missing types |
| Existing files | "Add to the existing files and never replace them" (an instruction) | `apply` writes a file only if it is missing or identical; otherwise it lists the conflicts and writes nothing |
| Dynamic zones | Page example with three section components and `on` populate | Supported in schemas and seed data; no preset uses one |
| Seed code | The agent writes typed TypeScript in `bootstrap` (`Modules.Documents.Params.Data.Input`, `as const` for blocks) | One generic module reads `seed/data.json` at run time, so there is no seed code to type |
| Seed guards | One per type (instruction) | One per type, one per image, one per permission (in code) |
| Relations in seeds | Example with `documentId` | A filter per relation (`{ "slug": "technology" }`), resolved by the seed |
| Images in seeds | Example `uploadOnce`; the agent finds or creates images | Ships 10 placeholder PNGs; presets use them; user images go in `seed/images/` |
| Languages | Create locales, set the default, delete `en` only in a new project; seed other locales with `update` | `locales` in the template; `en` is removed only when no entry uses it; `_localizations` per entry |
| Default locale | `getDefaultLocale()`, never `'en'` | The same |
| Populate | The front end sends an explicit populate on each request (`qs` example) | A `default-populate` route middleware per type; a request can still send its own `populate` |
| Public permissions | Code snippet in `bootstrap` | From the template; `apply` warns when a public type populates a relation the Public role can't read, or exposes an `email` field |
| Personal data | Summary says what public write access exposes | Same, plus `private: true` on personal emails in the presets; restaurant reservations are create-only |
| Private API | `scripts/api-token.js`, which the agent saves into the project | `apply --private`, then `token create` / `token delete` |
| Free port and start | Bash loop with `curl` exit code 7; wait loop with log check | `port` (binds the port to test it), `wait` (needs 204 and "Strapi started successfully" in this project's log) |
| Final check | One `curl -sg` call on the example page, read by the agent | `verify`: for every seeded type, 200 or 403 as expected, entry count, flat shape, the seeded entry with every field it set, no private field; refuses to run against an app from another folder |
| Front end | Next.js guidance | None |
| MySQL, PostgreSQL, GitHub, Strapi Cloud | A "Special requests" section | Short guidance |
| Paid features | Says which need a license, offers the free option, `STRAPI_LICENSE` for a key the user gives | The same rules; plan list checked against docs.strapi.io/cms/features |
| Tested by | Emilie on 5.67.0 (two projects); Mathilde's review runs | 6 runs by fresh agents on 5.68.0 (see the PR description) |

## What strapi-configuration now does better

- **The final check covers the whole project.** `verify` checks every seeded type, not one example URL. In testing, one agent ran it against another app on the same port by mistake: it failed with six 404s instead of passing. strapi-setup's check is one `curl` that the agent has to read correctly.
- **The result depends less on the agent.** Mathilde's review found that agents "had to fix or work around the skill each time, and they did it differently". Here, the agent writes only JSON, and the script does the rest the same way every time. In 6 test runs, every agent finished without working around the skill, except to restart after a port race. They raised four unclear points, which are now fixed.
- **Mistakes are caught before anything is written.** `apply` rejects a template with a broken relation or a seed field that doesn't exist, and lists every problem at once.
- **The first API call returns realistic content.** Presets ship with relations, images and components, and the populate middleware returns them without a `populate` parameter.
- **Existing files are safe by construction.** `apply` compares file contents and never overwrites; strapi-setup relies on the agent following "never replace".

## What strapi-setup does better

- **It teaches the agent Strapi 5.** The reference files explain the Document Service, populate, `on` for dynamic zones and the Strapi 4 patterns to avoid. An agent that later edits the project knows how. strapi-configuration hides most of this in the script.
- **It handles any request.** A page builder with dynamic zones, a multilingual site, a project with no content types: the agent adapts the examples. strapi-configuration is strongest when a preset fits.
- **It needs nothing but Markdown.** Any agent can read it. strapi-configuration needs Node to run its script (Node is already needed for Strapi, so this is a small cost).
- **It covers more of the path.** Next.js front end guidance, switching to MySQL or PostgreSQL (including recreating the admin), and Strapi Cloud's interactive login.
- **It is the official skill**, reviewed by Strapi's maintainers.

## What strapi-configuration can offer strapi-setup

| # | What | Where it would go in strapi-setup | How |
| --- | --- | --- | --- |
| 1 | A `verify` script: checks every seeded type (200 or 403, count, flat shape, the seeded entry with every field it set, no private field) and refuses an app that runs from another folder | New `skills/cms/strapi-setup/scripts/verify.mjs`; step 6 "Call the API" calls it before showing one response | Follow-up PR: a new file and a rewrite of step 6 |
| 2 | The `default-populate` route middleware, typed with `Core.MiddlewareFactory` so it compiles in strict mode | `references/v5-conventions.md`, new subsection after "Populate"; one line in step 2 and in "Front end" | Follow-up PR (or a short suggestion on #14 if Emilie wants it now) |
| 3 | Preset templates and placeholder images for common sites (blog, store, portfolio, restaurant), with relations and media already seeded | New `skills/cms/strapi-setup/assets/` (templates and images); step 2 "use a preset when the request matches one" | Follow-up PR; needs a decision on whether strapi-setup should ship content |
| 4 | Mark personal fields `"private": true` (an author's email) when their type is public | Step 5, after the exposure paragraph, and `references/content-modeling.md` | Suggestion on #14: one sentence |
| 5 | Seed data in a JSON file read at run time, which removes the TypeScript typing traps (`Data.Input`, `as const`) | `references/v5-conventions.md`, "Seeding", as an alternative | Follow-up PR |
| 6 | `wait` needs "Strapi started successfully" in this project's log, not only a 204 | Step 6 "Wait for it" loop: add the log condition | Suggestion on #14: one line in the loop |

Two observations from testing, for Emilie to decide on:

- A project created while `STRAPI_LICENSE` is set stores paid-feature permissions for the super admin. If the key is later removed, creating a locale fails with `No action found with id "plugin::content-releases.read"`. strapi-setup's step 3 creates locales in `bootstrap`, so this would stop the server. This looks like a Strapi bug more than a skill gap.
- Two runs started at the same time can pick the same free port. Both skills catch this in the wait step; strapi-setup could say "find a free port again" when the log shows `already used`.

## Where strapi-product-builder could hand off to strapi-setup

`strapi-product-builder` ([`skills/in-progress/strapi-product-builder/`](https://github.com/strapi/skills/tree/main/skills/in-progress/strapi-product-builder)) writes a build spec with milestones M1 to M8 for another agent to follow. Two milestones repeat what strapi-setup now does, and one of them still has the problems Mathilde found:

- **M1, "Strapi scaffold"** (`SKILL.md`, the "Strapi scaffold" bullet, and `templates/06-build-spec.template.md`, "Setup commands"): the command uses `--skip-cloud`, which does nothing now, and passes `--dbpassword` on the command line, where npm logs it. It creates no admin user. The hand-off: "If the strapi-setup skill is installed, follow its steps 0 and 1. Otherwise use this command", with the command updated to `--admin-email` and `STRAPI_INITIAL_ADMIN_PASSWORD`, and without `--skip-cloud` and `--dbpassword`. For PostgreSQL, strapi-setup's "Special requests" section already says how to create the project with SQLite and switch.
- **M7, "Seed data + media uploads"** (`06-build-spec.template.md`, "M7"): the hand-off points to strapi-setup step 4 and `references/v5-conventions.md`, "Seeding" (one guard per type, default locale, relations by `documentId`, media upload with a file-name guard). Product-builder keeps what strapi-setup doesn't cover: seeding users through the Users & Permissions service, and permissions for both the Public and Authenticated roles (its cookbook entries "Seed end-user accounts that can actually log in" and "Seed BOTH roles").
- **M4, "route middlewares (default population)"** asks for the same middleware that strapi-configuration generates. If item 2 above lands in strapi-setup, M4 can point to it.
- **M8, "smoke test"** could run strapi-setup's verify script, if item 1 lands.

Product-builder's rule that a spec must be self-contained ("a pasted `06-build-spec.md` in a fresh agent session cannot read this skill's files") means each hand-off needs both forms: "use strapi-setup if it is installed", followed by the inline steps.
