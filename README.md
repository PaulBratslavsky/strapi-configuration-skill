# Strapi Configuration Skill

A skill for Claude Code (and other coding agents that read `SKILL.md` files) that creates a Strapi 5 project for a kind of website. The project comes with its content types, components, seed content with images and relations, a populate middleware per content type, and a REST API. The skill checks the API before it finishes.

You pick a preset (blog, e-commerce, portfolio, restaurant) or describe your site. The agent then creates the project, its first admin user, the content model and the seed content, starts Strapi and checks every endpoint.

## Install

Copy this folder to one of these places, then start a new Claude Code session:

- `<your-folder>/.claude/skills/strapi-configuration/` for one folder
- `~/.claude/skills/strapi-configuration/` for every folder

It needs Node.js 22 to 26 and npm. It works in an empty folder.

## Use

Ask for a project in plain words:

```
Create a Strapi blog project in ./my-blog
Create a Strapi project for a yoga studio: classes, teachers, a weekly schedule, a homepage and an about page
Add the restaurant preset to my Strapi project in ./site
Create a French-only Strapi site for a bakery. The API must be private.
```

| Preset | Content |
| --- | --- |
| `blog` | Articles (with author, category, tags and cover image), Authors, Categories, Tags, Homepage, About, Global |
| `ecommerce` | Products (with category and images), Categories, Reviews, Homepage, Global |
| `portfolio` | Projects (with category, cover and gallery), Project categories, Skills, Testimonials, Homepage, About, Contact, Global |
| `restaurant` | Menu items (with category and image), Menu categories, Reservations, Locations, Homepage, About, Global |

For a site that matches no preset, the agent writes a template from your description, in the same format as the presets.

## What you get

- A Strapi 5 project (SQLite, TypeScript), created with `npx create-strapi@latest`.
- A first admin user. Its password is generated for this project and kept in `.env` as `INITIAL_ADMIN_PASSWORD`. The agent never prints it.
- `src/api/<name>/` for each content type: schema, controller, service and route.
- `src/api/<name>/middlewares/default-populate.ts` for each content type with relations, images or components. The API returns those fields without a `populate` parameter. A request that sends its own `populate` gets what it asked for.
- `src/components/` with the shared and site-specific components.
- Seed content in `seed/data.json` and images in `seed/images/`, loaded by `src/template-seed.ts` from `bootstrap` in `src/index.ts`. A restart never duplicates content.
- Public read access to the content the site shows. With a private API, the Public role stays closed and a read-only token is kept in `.env` as `STRAPI_API_TOKEN`.

Then start it again any time:

```bash
cd my-blog
npm run develop
```

```bash
curl -sg "http://localhost:1337/api/articles?filters[slug][\$eq]=getting-started-with-strapi"
```

The article comes back with its author, category, tags, cover image and SEO component, with no `populate` in the URL.

## The script

`scripts/strapi-config.mjs` does the parts that must be exact. The agent runs it; you can too.

| Command | What it does |
| --- | --- |
| `inspect <dir>` | Says what `<dir>` holds: nothing, a Strapi 5 project, a Strapi 4 project, or other files |
| `apply <preset or file> <project> [--private]` | Checks a template, then writes it into a Strapi 5 project. Never overwrites a file that has other content |
| `token create <project>` / `token delete <project>` | Creates or deletes a read-only API token in `.env` |
| `port <project>` | Finds a free port from 1337 up and sets `PORT` in `.env` |
| `wait <project>` | Waits until this project answers, or stops on an error in `strapi.log` |
| `verify <project>` | Calls the REST API and checks the seeded content, relations, images and permissions |

## Add your own preset

Write a JSON file in `templates/` in the format described in `SKILL.md` ("Template format"). Check it against a new Strapi 5 project:

```bash
node scripts/strapi-config.mjs apply templates/my-preset.json ./test-project
```

`apply` lists every error it finds (a relation to a missing type, a field the seed sets that doesn't exist, a public relation the Public role can't read) before it writes anything.

## What this skill does not do

- Strapi 4 projects. It stops and points to `npx @strapi/upgrade major`.
- Deploying, or creating anything on GitHub or Strapi Cloud, unless you ask.
- Paid features (Releases, Content History, Review Workflows, Audit Logs, SSO). It says which plan each one needs and offers the free option when there is one. It never asks for or generates a license key.
