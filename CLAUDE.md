# Strapi Configuration Skill: development notes

## Layout

```
SKILL.md                    # The skill: steps the agent follows
README.md                   # For people installing the skill
scripts/strapi-config.mjs   # inspect, apply, token, port, wait, verify (Node only, no packages)
files/template-seed.ts      # Seed code copied into each project as src/template-seed.ts
templates/*.json            # Preset templates
assets/images/*.png         # Placeholder images the presets use
notes/                      # Requirements and comparison notes (not loaded by the skill)
```

## How a run works

1. `inspect` reads the target folder.
2. `npx create-strapi@latest … --admin-email` creates the project and its first admin, with a generated password passed in `STRAPI_INITIAL_ADMIN_PASSWORD`.
3. `apply` validates the template, then writes content types, components, middlewares, `src/template-seed.ts`, `seed/data.json`, `seed/images/` and `seed/template.json`, and wires `seedFromTemplate(strapi)` into `bootstrap` in `src/index.ts`.
4. On every start, `bootstrap` sets up locales, seeds each empty content type, and grants missing public permissions.
5. `port`, `wait` and `verify` start the project and check its REST API.

## Rules for changes

- **Never overwrite.** `apply` writes a file only if it is missing or already has the same content. Keep it that way: it is what makes a second run and an existing project safe.
- **Generated TypeScript must compile in strict mode.** Strapi stops on a type error. Middlewares use `Core.MiddlewareFactory`; the seed uses `Core.Strapi`.
- **Never write `'en'`.** Seed code reads the default locale from the i18n locales service.
- **Never print secrets** in script output: admin password, API token, license key.
- **Check every Strapi API against the source of the latest release** (`gh release list -R strapi/strapi`) and docs.strapi.io before changing it.

## Testing a change

Create the test project without a license key in the environment. A project created while `STRAPI_LICENSE` is set stores paid-feature permissions, and creating a locale later fails once the key is gone.

```bash
env -u STRAPI_LICENSE bash -c 'STRAPI_INITIAL_ADMIN_PASSWORD="Aa1$(openssl rand -hex 16)" npx create-strapi@latest /tmp/test-app --non-interactive --dbclient=sqlite --typescript --no-example --no-git-init --use-npm --admin-email=test@example.com'
node scripts/strapi-config.mjs apply blog /tmp/test-app
node scripts/strapi-config.mjs port /tmp/test-app
(cd /tmp/test-app && env -u STRAPI_LICENSE npm run develop > strapi.log 2>&1 &)
node scripts/strapi-config.mjs wait /tmp/test-app && node scripts/strapi-config.mjs verify /tmp/test-app
```

Run all four presets after a change to `files/template-seed.ts` or `scripts/strapi-config.mjs`. Delete the test project afterwards.

## Ideas not done yet

- More presets (SaaS landing page, events, real estate, news).
- A preset with a dynamic-zone page builder and `on` populate in the middleware.
- Seeding users and the Authenticated role for sites with logins.
