---
name: strapi-configuration
description: >-
  Create a new Strapi 5 project for a kind of website (blog, e-commerce,
  portfolio, restaurant, or one the user describes) with its content types,
  components, seed content with images and relations, a populate middleware
  per content type, and a REST API that is checked before the skill finishes.
  Also adds a preset to an existing Strapi 5 project. Use when the user asks
  for a Strapi project or a headless CMS for a specific site, or names one of
  the presets. Not for Strapi 4 projects or for backends that are not a CMS.
compatibility: Node.js 22 to 26 and npm. Works in an empty folder; needs network access for npx create-strapi.
allowed-tools: Bash Read Write Edit Glob Grep
metadata:
  author: PaulBratslavsky
  version: "0.2.0"
---

# Strapi Configuration Skill

This skill creates a Strapi 5 project from a template and checks that its REST API works. A template is a JSON file that holds the content types, components, populate middleware, seed content and public permissions of one kind of site. The skill has four preset templates. For any other site, you write a template from the user's description.

`<skill-dir>` below is the folder that holds this `SKILL.md`. All the work that must be exact is done by one script, `<skill-dir>/scripts/strapi-config.mjs`. Run it with `node`; it needs no packages.

| Command | What it does |
| --- | --- |
| `inspect <dir>` | Says what `<dir>` holds: nothing, a Strapi 5 project, a Strapi 4 project, or other files |
| `apply <preset or file> <project> [--private]` | Writes the template into the project. Never overwrites a file that has other content |
| `token create <project>` / `token delete <project>` | Creates or deletes a read-only API token, kept in `.env` |
| `port <project>` | Finds a free port from 1337 up and sets `PORT` in `.env` |
| `wait <project>` | Waits until this project answers, or stops on an error in `strapi.log` |
| `verify <project>` | Calls the REST API and checks the seeded content, relations, images and permissions |

## Presets

| Preset | Content |
| --- | --- |
| `blog` | Articles (with author, category, tags and cover image), Authors, Categories, Tags, Homepage, About, Global |
| `ecommerce` | Products (with category and images), Categories, Reviews, Homepage, Global |
| `portfolio` | Projects (with category, cover and gallery), Project categories, Skills, Testimonials, Homepage, About, Contact, Global |
| `restaurant` | Menu items (with category and image), Menu categories, Reservations, Locations, Homepage, About, Global |

The preset files are in `<skill-dir>/templates/`. Every content type that has relations, images or components gets a `default-populate` middleware. The REST API then returns those fields without a `populate` parameter.

## Rules for the whole run

- **Strapi 5 only.** Never write Strapi 4 code (`data.attributes`, the Entity Service, numeric `id` in API calls).
- **Work without questions** once you know what to build. Make reasonable choices and list them in your summary. Stop and ask only where a step says so.
- **Never delete or replace** files, folders, content, locales or users that this run did not create.
- **Never print a secret.** The admin password, API tokens and license keys stay in `.env`. Your summary says where they are, not what they are.
- **Do not deploy or touch an external service** (GitHub, Strapi Cloud, a database server, DNS) unless the user asked for it.

## Step 0: Check the folder

Decide where the project goes. Use the folder the user named. Otherwise use a new folder named after the site (for example `my-blog`) inside the current folder. Then run:

```bash
node <skill-dir>/scripts/strapi-config.mjs inspect <target-folder>
```

| `state` | What to do |
| --- | --- |
| `missing` or `empty` | Go to step 1. |
| `strapi5` | Don't create a project or an admin user. Skip step 2 and apply the template to this project in step 4. If `appliedTemplate` names the same template, this is a second run: go to step 4, which writes nothing new, then steps 6 and 7. |
| `strapi4-or-older` | Stop. Tell the user that this skill covers Strapi 5 only, and that the official upgrade tool is `npx @strapi/upgrade major`. Change nothing. |
| `not-empty` | Never delete or move what is there. If `nestedStrapiProjects` lists a Strapi 5 project and the user asked to add to "my project", use that project. Otherwise create the project in a new subfolder with an unused name. Ask only if the user required this exact folder. |

## Step 1: Choose the template

- **The user names a preset or a site that matches one** ("a blog", "an online store", "my portfolio", "a restaurant site"): use that preset.
- **The user describes another site** ("a site for my yoga studio with classes and teachers"), or a site that only partly matches a preset (products plus an About page): write a custom template (step 3), starting from the closest preset.
- **The user asks for a Strapi project but says nothing about the site**: ask once, with this menu, then continue without more questions:

  ```
  Which kind of project do you want?
  1. Blog: articles, authors, categories, tags, homepage, about, global settings
  2. E-commerce: products, categories, reviews, homepage, global settings
  3. Portfolio: projects, skills, testimonials, homepage, about, contact
  4. Restaurant: menu items, categories, reservations, locations, homepage
  5. Something else: describe it
  ```

A folder name is not a choice of preset. `./my-blog` as an output path does not mean the user picked the blog preset.

Also decide two things from the request:

- **Public or private API.** The default is a public, read-only API for the content the site shows. If the user says the content must not be public, or asks for an API that needs a token, use `--private` in step 4.
- **Languages.** Note the main language and any others. Step 3 explains how to set them.

## Step 2: Create the project and its first admin user

Check the flags of the current release first. `--admin-email` needs `create-strapi` 5.66 or later:

```bash
npx create-strapi@latest --help
```

Then create the project with SQLite and TypeScript, with no example data and no prompt. Run this as one command, so the password never appears in a command line or in your output:

```bash
ADMIN_EMAIL='admin@example.com'               # or the email the user gave
ADMIN_PASSWORD="Aa1$(openssl rand -hex 16)"   # or the password the user gave, in single quotes
STRAPI_INITIAL_ADMIN_PASSWORD="$ADMIN_PASSWORD" npx create-strapi@latest <project> --non-interactive --dbclient=sqlite --typescript --no-example --no-git-init --use-npm --admin-email="$ADMIN_EMAIL"
[ -f <project>/.env ] && printf "\n# First admin user, created at setup\nINITIAL_ADMIN_EMAIL='%s'\nINITIAL_ADMIN_PASSWORD='%s'\n" "$ADMIN_EMAIL" "$ADMIN_PASSWORD" >> <project>/.env
```

- **Generate a new password for every project.** Never use a fixed or sample password. If the user gave a password, use it and leave out the last line, because they already know it.
- Strapi's password rules: 8 or more characters, at least one lowercase letter, one uppercase letter and one number, no line break, and at most 72 bytes. The generated password meets them.
- `STRAPI_INITIAL_ADMIN_PASSWORD` keeps the password out of npm's debug log. Never use `--admin-password`, because npm writes the command line to `~/.npm/_logs`.
- Don't add `--skip-cloud`. It is a hidden flag that `create-strapi` ignores.
- If a prompt still appears, run the command again with the missing flag. Don't answer it by hand.
- Check the result: `cd <project> && npm ls @strapi/strapi` must show 5.x, and the `create-strapi` output must say "Admin user created".

**Fallback, only if the project has no admin user** (for example, an older `create-strapi`). Run it from the project folder, with the credentials already in `.env` as above:

```bash
grep '^INITIAL_ADMIN_PASSWORD=' .env | cut -d= -f2- | tr -d "'" | npx --no strapi admin:create-user --email='admin@example.com' --firstname=Admin --password-stdin
```

`already exists` means the admin user is there. Treat it as done, and never retry with another email.

## Step 3: Write a custom template (custom sites only)

Skip this step for a preset in English. For a custom site, or a preset in another language, write the template to `<project>/seed/template.json`. Start from the closest preset in `<skill-dir>/templates/`, and follow "Template format" below.

Design the content model from the description:

- **Collection types** for the main things of the site (classes, teachers, events). Give each one a `title` or `name` (string, required), a `slug` (`uid` with `targetField`), a description, and the relations between them.
- **Single types** for one-off pages. Always add `homepage` and `global` (`siteName`, `siteDescription`, `favicon`, `defaultSeo`).
- **Components** for repeated groups of fields. Reuse `shared.seo` on every public page type.
- **Seed content**: 2 to 5 realistic entries per collection type, and one per single type. Fill relations and images (see "Seed values" below). Write the text in the site's main language.
- **Middleware**: one `populate` per type that has relations, images or components. List the fields the front end needs, as in the presets.
- **Public permissions**: `find` and `findOne` for collection types the site shows, and `find` for single types. Give `create` only to a type that takes submissions from visitors (bookings, contact messages), and never `find` on a type that holds visitors' personal data.

**Languages.** Add a `locales` section to the template:

- Main language not English: `"locales": { "default": "fr" }`. If the user wants no English at all, also add `"remove": ["en"]`. The seed removes a locale only if no entry uses it, because deleting a locale deletes its content.
- Several languages: `"locales": { "default": "en", "others": ["fr", "de"] }`. Turn on i18n for each translated type (`"pluginOptions": { "i18n": { "localized": true } }`) and for each translated field. Add the other languages to each seed entry with `"_localizations": { "fr": { ...translated fields } }`.
- The seed always reads the default locale from Strapi. Never write `'en'` by name in seed code.

To keep a custom template for later, copy `<project>/seed/template.json` to `<skill-dir>/templates/<name>.json`. Do this only if the user asks.

## Step 4: Apply the template

```bash
node <skill-dir>/scripts/strapi-config.mjs apply <preset or path to template.json> <project> [--private]
```

The command checks the template first, and writes nothing if it finds an error. It then writes:

- `src/api/<name>/`: the schema, controller, service and route of each content type, and `middlewares/default-populate.ts` where the template has a populate config.
- `src/components/<category>/<name>.json` for each component.
- `src/template-seed.ts`, the seed code, and `seed/data.json`, the seed content, permissions and locales. Images go to `seed/images/`.
- `seed/template.json`, a copy of the template (`verify` reads it).
- In `src/index.ts`: a call to `seedFromTemplate(strapi)` in `bootstrap`. The command changes `src/index.ts` only if it is still the file that `create-strapi` generated.

Read the output:

- `ERROR` lines: fix the template and run the command again.
- `CONFLICT` lines: a content type or component with the same name already exists with other fields. Nothing was written. Rename the clashing items in a copy of the template (step 3), or ask the user which one to keep. Never delete the existing one.
- `ACTION NEEDED`: `src/index.ts` already has its own code. Add the import and the `await seedFromTemplate(strapi);` line it shows inside the existing `bootstrap`. Keep everything else, and keep the `defineApp` wrapper.
- `WARNING` lines: read each one. If a relation would be dropped from public responses, or a person's email would be public, fix the template. Otherwise mention the warning in your summary.

The seed runs in `bootstrap`, so it runs at every start. It seeds a content type only when that type has no entry yet, uploads an image only once (by file name), and grants only missing permissions. Restarting the server never duplicates content.

## Step 5: Private API (only with `--private`)

`--private` ignores the template's `publicPermissions`, so the Public role stays closed. Create a read-only API token while the server is stopped:

```bash
node <skill-dir>/scripts/strapi-config.mjs token create <project>
```

The token goes to `.env` as `STRAPI_API_TOKEN` and is never printed. It can read every content type. If a front end needs it, keep it and use it server-side only. Otherwise, after step 6 passes, stop the server and run `token delete <project>`.

## Step 6: Start and verify

**Pick a free port.** If another app already uses 1337, Strapi can't start, and the checks would call that other app:

```bash
node <skill-dir>/scripts/strapi-config.mjs port <project>
```

Never stop the other app.

**Start the server in the background.** `npm run develop` never exits. Use your agent's background-run option (in Claude Code: `run_in_background`), because a plain `&` may stop at the end of a tool call:

```bash
cd <project> && npm run develop > strapi.log 2>&1
```

**Wait for it:**

```bash
node <skill-dir>/scripts/strapi-config.mjs wait <project>
```

`wait` stops after 180 seconds, or as soon as `strapi.log` shows `[ERROR]`, a TypeScript error or `already used`, and prints the end of the log. It reports ready only when `/_health` answers 204 and the log says this project started. If it fails, fix the cause, start again and wait again. If the log says `already used`, another app took the port after you ran `port`: run `port` again, then start and wait again.

**Verify**, only after `wait` reported ready:

```bash
node <skill-dir>/scripts/strapi-config.mjs verify <project>
```

`verify` first checks that the app on the port runs from this project folder. It then calls the API without a `populate` parameter, and for each seeded content type checks that:

- a public type answers 200 without a token, and a closed type answers 403 (and 200 with `STRAPI_API_TOKEN`, if there is one);
- the response has the seeded number of entries, in the flat Strapi 5 shape;
- the first seeded entry comes back, with every field it set. Relations, images and components count only where the middleware populates them;
- no `private` field is in the response.

Every line must say `PASS`. An empty `data` is a failure, never a success. If a relation is missing, the Public role (or the token) probably can't read the relation's target type.

Then show the user one real response. When every check passes, `verify` prints a `curl -sg` command for one seeded entry: run it from the project folder. Keep the `-g`, which stops curl from reading `[...]` as a pattern.

For a project with no content types, check that `/_health` answers 204 and `/admin` answers 200.

## Step 7: Summary

Tell the user:

- The Strapi version, the project folder, and how to start it (`npm run develop`).
- The admin URL (`http://localhost:<port>/admin`), the admin email, and where the password is (`INITIAL_ADMIN_PASSWORD` in `.env`). Suggest changing it before going live. Never print it.
- The template used, the content types and components, and how many entries were seeded.
- Which types use the default-populate middleware.
- What anyone can do without a token. Name each write action: for example, "anyone can create reservations without a token". For a private API, say that the API needs the token in `.env`.
- The `verify` result, and the choices you made, including anything you could not do.

## Paid features

These features need a paid Strapi license (source: docs.strapi.io/cms/features):

- Growth plan: Releases, Content History, Live Preview and Strapi AI. Single Sign-On is a paid add-on.
- Enterprise plan: Single Sign-On, Review Workflows and Audit Logs.

When the user asks for one of them, say that it needs a paid plan, and offer the free option when there is one. For an approval step before publishing: Draft & Publish with custom admin roles, where authors can create and edit, and only an editor role can publish.

Never ask for, invent or generate a license key. If the user gives one, put it in `.env` as `STRAPI_LICENSE` and restart the server. Never repeat it, log it, or copy it anywhere else, including `.env.example` and your summary.

## Other requests

- **MySQL or PostgreSQL**: this skill creates SQLite projects. If the user asks for another database, pass `--dbclient=mysql` or `--dbclient=postgres` and the other `--db...` flags in step 2, but never `--dbpassword` with a real password (npm logs the command line). Put `DATABASE_PASSWORD` in `.env` instead.
- **GitHub**: the project is created without git. If asked, run `git init`, check with `git check-ignore .env` that `.env` is ignored, and create the repository as private unless the user said otherwise.
- **Deploying**: only if asked. `npx strapi login` is interactive, so ask the user to run it. Before going live, list what the Public role can do and get the user's OK if anything other than reading is open.
- **GraphQL**: install `@strapi/plugin-graphql`. It is not included by default.

## Template format

A template has these top-level keys. `seedData` is seeded in the order of its keys, so put relation targets first.

```json
{
  "name": "my-preset",
  "displayName": "My Preset",
  "description": "What this preset provides",
  "locales": { "default": "en", "others": [], "remove": [] },
  "contentTypes": {
    "<singular-name>": {
      "kind": "collectionType | singleType",
      "collectionName": "<plural_name_with_underscores>",
      "info": { "singularName": "<singular-name>", "pluralName": "<plural-name>", "displayName": "<Display Name>", "description": "" },
      "options": { "draftAndPublish": true },
      "pluginOptions": {},
      "attributes": { "<field>": { "type": "<type>" } }
    }
  },
  "components": {
    "<category>": {
      "<component-name>": {
        "collectionName": "components_<category>_<component_name>",
        "info": { "displayName": "<Display Name>", "icon": "<icon>" },
        "attributes": { }
      }
    }
  },
  "middlewares": {
    "<singular-name>": { "populate": { "<field>": { "fields": ["name", "slug"] } } }
  },
  "seedData": {
    "<singular-name>": [ { "<field>": "<value>" } ]
  },
  "publicPermissions": {
    "<singular-name>": ["find", "findOne"]
  }
}
```

`locales` is optional. Single types only have `find`, `update` and `delete` actions. Seed a single type as a list with one entry.

### Seed values

| Field type | Seed value |
| --- | --- |
| Text, number, boolean, enumeration, JSON | The value itself |
| `date`, `datetime`, `time` | `"2026-12-23"`, `"2026-12-23T10:00:00.000Z"`, `"07:00:00.000"` |
| `richtext` | A Markdown string |
| `blocks` | Strapi blocks JSON, for example `[{ "type": "paragraph", "children": [{ "type": "text", "text": "Hello." }] }]` |
| `relation` | A filter that finds the target entry, for example `{ "slug": "technology" }`, or a list of them for a to-many relation. Set it on the side that has `inversedBy`. |
| `media` | `{ "file": "photo-1.png", "alt": "Description" }`, or a list of them for a multiple media field. The file comes from `<skill-dir>/assets/images/` or the project's `seed/images/`. |
| `component` | An object with the component's fields, or a list of them if it is repeatable |
| `dynamiczone` | A list of objects, each with `"__component": "<category>.<name>"` and the component's fields |

The skill ships these placeholder images: `photo-1.png` to `photo-6.png` (800×450), `avatar-1.png` to `avatar-3.png` (256×256) and `logo.png` (256×256). Use the user's own images when they give some: copy them to `<project>/seed/images/` before step 4.

Add `"private": true` to a field that must never be in API responses, such as a person's email.

### Field types

| Type | Example |
| --- | --- |
| `string` | `{ "type": "string" }` |
| `text` | `{ "type": "text", "maxLength": 500 }` |
| `richtext` | `{ "type": "richtext" }` (Markdown) |
| `blocks` | `{ "type": "blocks" }` (structured rich text) |
| `email` | `{ "type": "email", "private": true }` |
| `integer`, `float`, `decimal` | `{ "type": "integer" }` |
| `boolean` | `{ "type": "boolean", "default": false }` |
| `date`, `datetime`, `time` | `{ "type": "date" }` |
| `uid` | `{ "type": "uid", "targetField": "title" }` |
| `enumeration` | `{ "type": "enumeration", "enum": ["a", "b", "c"] }` |
| `media` | `{ "type": "media", "multiple": false, "allowedTypes": ["images"] }` |
| `relation` | `{ "type": "relation", "relation": "manyToOne", "target": "api::author.author", "inversedBy": "articles" }` |
| `component` | `{ "type": "component", "repeatable": false, "component": "shared.seo" }` |
| `dynamiczone` | `{ "type": "dynamiczone", "components": ["shared.media", "shared.rich-text"] }` |
| `json` | `{ "type": "json" }` |

The other side of a relation uses `mappedBy`: `{ "type": "relation", "relation": "oneToMany", "target": "api::article.article", "mappedBy": "author" }`.

## Strapi 5 facts this skill relies on

- REST responses are flat: `data.title`, not `data.attributes.title`. Entries are identified by `documentId`.
- Nothing is populated by default, and `populate=*` goes one level deep. The default-populate middleware sets `ctx.query.populate` only when the request has no `populate` parameter, so a front end can still ask for something else.
- In a `populate` with `on` for a dynamic zone, every component that isn't listed is dropped from the response, with no error.
- A relation is dropped from the response, with no error, when the caller can't read its target type.
- Every command that loads Strapi runs `bootstrap()`, so `admin:create-user` and `token create` also run the seed. If one of them fails, check the seed first.
- Code inside Strapi uses the Document Service API (`strapi.documents(uid)`), not the Entity Service.
- `src/index.ts` uses `defineApp` from `@strapi/strapi`, which types `strapi` in `bootstrap`. The TypeScript build runs in strict mode and stops the server on a type error.
