#!/usr/bin/env node
/**
 * strapi-config: the commands behind the strapi-configuration skill. Node 18+ only, no packages.
 *
 *   inspect <dir>                     Says what is in <dir>: nothing, Strapi 5, Strapi 4, or something else.
 *   apply <template> <dir> [--private] Writes a template's content types, components, middlewares
 *                                     and seed into the Strapi 5 project in <dir>. Writes nothing
 *                                     if a file it needs already exists with other content.
 *   port <dir>                        Finds a free port from 1337 up and sets PORT in <dir>/.env.
 *   wait <dir> [--log strapi.log] [--timeout 180]
 *                                     Waits until the project in <dir> answers, or stops on an error in the log.
 *   verify <dir>                      Calls the REST API of the running project and checks the seeded content.
 *   token <create|delete> <dir>       Creates or deletes a read-only API token, kept in <dir>/.env as
 *                                     STRAPI_API_TOKEN. Never prints it. Run it while the server is stopped.
 *
 * <template> is a preset name (blog, ecommerce, portfolio, restaurant) or a path to a template JSON file.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED_FILE = path.join('seed', 'data.json');
const TEMPLATE_COPY = path.join('seed', 'template.json');
const TOKEN_NAME = 'strapi-configuration-read-only';

const fail = (message) => {
  console.error(`ERROR: ${message}`);
  process.exit(1);
};
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (file) => fs.existsSync(file);
const apiUid = (name) => `api::${name}.${name}`;

/* ---------------------------------------------------------------- inspect */

function strapiVersion(dir) {
  const pkgFile = path.join(dir, 'package.json');
  if (!exists(pkgFile)) return null;
  const pkg = readJson(pkgFile);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const declared = deps['@strapi/strapi'] ?? deps.strapi;
  if (!declared) return null;
  let installed = null;
  const installedPkg = path.join(dir, 'node_modules', '@strapi', 'strapi', 'package.json');
  if (exists(installedPkg)) installed = readJson(installedPkg).version;
  const major = Number(String(installed ?? declared).replace(/^[^\d]*/, '').split('.')[0]);
  return { declared, installed, major };
}

function inspect(dir) {
  const target = path.resolve(dir);
  if (!exists(target)) return { state: 'missing', dir: target };
  if (!fs.statSync(target).isDirectory()) return { state: 'not-a-folder', dir: target };

  const here = strapiVersion(target);
  if (here) {
    return {
      state: here.major >= 5 ? 'strapi5' : 'strapi4-or-older',
      dir: target,
      version: here.installed ?? here.declared,
      hasAdminEnv: exists(path.join(target, '.env')) && /^INITIAL_ADMIN_PASSWORD=/m.test(fs.readFileSync(path.join(target, '.env'), 'utf8')),
      appliedTemplate: exists(path.join(target, TEMPLATE_COPY)) ? readJson(path.join(target, TEMPLATE_COPY)).name ?? 'custom' : null,
      contentTypes: exists(path.join(target, 'src', 'api')) ? fs.readdirSync(path.join(target, 'src', 'api')).filter((n) => !n.startsWith('.')) : [],
    };
  }

  const entries = fs.readdirSync(target).filter((name) => !['.DS_Store', '.git', '.claude', '.agents'].includes(name));
  // A Strapi project one level down, for example ./my-project.
  const nested = entries
    .map((name) => path.join(target, name))
    .filter((p) => fs.statSync(p).isDirectory())
    .map((p) => ({ dir: p, ...(strapiVersion(p) ?? {}) }))
    .filter((p) => p.major);
  return { state: entries.length === 0 ? 'empty' : 'not-empty', dir: target, entries: entries.slice(0, 20), nestedStrapiProjects: nested };
}

/* ---------------------------------------------------------------- apply */

function loadTemplate(nameOrPath) {
  const presetFile = path.join(SKILL_DIR, 'templates', `${nameOrPath}.json`);
  const isFile = exists(nameOrPath) && fs.statSync(nameOrPath).isFile();
  const file = isFile ? nameOrPath : exists(presetFile) ? presetFile : null;
  if (!file) {
    const presets = fs.readdirSync(path.join(SKILL_DIR, 'templates')).map((f) => f.replace(/\.json$/, ''));
    fail(`no template "${nameOrPath}". Presets: ${presets.join(', ')}, or give a path to a JSON file.`);
  }
  return { file: path.resolve(file), template: readJson(file) };
}

function projectComponentExists(dir, uid) {
  const [category, name] = uid.split('.');
  return exists(path.join(dir, 'src', 'components', category, `${name}.json`));
}

function projectContentTypeExists(dir, uid) {
  const match = /^api::([^.]+)\.([^.]+)$/.exec(uid);
  return match && exists(path.join(dir, 'src', 'api', match[1], 'content-types', match[2], 'schema.json'));
}

function mediaValues(value) {
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) => (typeof item === 'string' ? item : item?.file)).filter(Boolean);
}

/** Checks a template before anything is written. Returns errors (blocking) and warnings. */
function validate(template, dir) {
  const errors = [];
  const warnings = [];
  const types = template.contentTypes ?? {};
  const components = {};
  for (const [category, list] of Object.entries(template.components ?? {})) {
    for (const [name, schema] of Object.entries(list)) components[`${category}.${name}`] = schema;
  }
  const hasType = (uid) => Object.keys(types).some((n) => apiUid(n) === uid) || projectContentTypeExists(dir, uid);
  const hasComponent = (uid) => uid in components || projectComponentExists(dir, uid);
  const attributesOf = (uid) => components[uid]?.attributes ?? {};

  for (const key of ['contentTypes', 'components', 'seedData', 'publicPermissions']) {
    if (!(key in template)) errors.push(`the template has no "${key}" section`);
  }

  for (const [name, schema] of Object.entries(types)) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) errors.push(`content type name "${name}": use lowercase letters, numbers and dashes`);
    for (const key of ['kind', 'collectionName', 'info', 'attributes']) {
      if (!schema[key]) errors.push(`${name}: missing "${key}"`);
    }
    if (schema.info?.singularName !== name) errors.push(`${name}: info.singularName must be "${name}"`);
    if (schema.info?.pluralName === name) errors.push(`${name}: pluralName must differ from singularName`);
    if ('draftAndPublish' in schema) errors.push(`${name}: draftAndPublish goes inside "options"`);

    for (const [field, attribute] of Object.entries(schema.attributes ?? {})) {
      if (attribute.type === 'relation') {
        if (!hasType(attribute.target)) errors.push(`${name}.${field}: relation target ${attribute.target} does not exist`);
        const otherSide = attribute.inversedBy ?? attribute.mappedBy;
        const targetName = /^api::([^.]+)\./.exec(attribute.target)?.[1];
        const targetAttr = types[targetName]?.attributes?.[otherSide];
        if (otherSide && types[targetName] && !targetAttr) errors.push(`${name}.${field}: ${targetName} has no field "${otherSide}"`);
        if (targetAttr && (targetAttr.inversedBy ?? targetAttr.mappedBy) !== field) {
          errors.push(`${name}.${field} and ${targetName}.${otherSide} must point to each other (inversedBy/mappedBy)`);
        }
      }
      if (attribute.type === 'component' && !hasComponent(attribute.component)) errors.push(`${name}.${field}: component ${attribute.component} does not exist`);
      if (attribute.type === 'dynamiczone') {
        for (const uid of attribute.components ?? []) if (!hasComponent(uid)) errors.push(`${name}.${field}: component ${uid} does not exist`);
      }
    }
  }

  for (const [uid, schema] of Object.entries(components)) {
    for (const key of ['collectionName', 'info', 'attributes']) if (!schema[key]) errors.push(`component ${uid}: missing "${key}"`);
    for (const [field, attribute] of Object.entries(schema.attributes ?? {})) {
      if (attribute.type === 'component' && !hasComponent(attribute.component)) errors.push(`component ${uid}.${field}: component ${attribute.component} does not exist`);
    }
  }

  for (const [name, config] of Object.entries(template.middlewares ?? {})) {
    if (!types[name]) errors.push(`middleware for "${name}": there is no such content type in the template`);
    else if (!config.populate) errors.push(`middleware for "${name}": wrap the config in { "populate": … }`);
    else {
      for (const field of Object.keys(config.populate)) {
        if (!types[name].attributes[field]) errors.push(`middleware for "${name}": "${field}" is not a field of ${name}`);
      }
    }
  }

  const images = new Set();
  const checkValues = (where, attributes, values) => {
    for (const [field, value] of Object.entries(values)) {
      if (field === '_localizations') continue;
      const attribute = attributes[field];
      if (!attribute) {
        errors.push(`${where}: "${field}" is not a field`);
        continue;
      }
      if (attribute.type === 'media') mediaValues(value).forEach((file) => images.add(file));
      if (attribute.type === 'component' && value) {
        (Array.isArray(value) ? value : [value]).forEach((item) => checkValues(`${where}.${field}`, attributesOf(attribute.component), item));
      }
      if (attribute.type === 'dynamiczone') {
        for (const item of value ?? []) {
          if (!item.__component) errors.push(`${where}.${field}: each item needs "__component"`);
          else checkValues(`${where}.${field}`, attributesOf(item.__component), Object.fromEntries(Object.entries(item).filter(([k]) => k !== '__component')));
        }
      }
      if (attribute.type === 'relation' && value && (typeof value !== 'object')) {
        errors.push(`${where}.${field}: a relation is a filter such as { "slug": "…" }, or a list of them`);
      }
    }
  };
  const seedOrder = Object.keys(template.seedData ?? {}).filter((k) => !k.startsWith('_'));
  for (const name of seedOrder) {
    const entries = template.seedData[name];
    if (!types[name] && !projectContentTypeExists(dir, apiUid(name))) {
      errors.push(`seedData "${name}": there is no such content type`);
      continue;
    }
    if (!Array.isArray(entries)) {
      errors.push(`seedData "${name}": use a list, even for a single type`);
      continue;
    }
    const attributes = types[name]?.attributes ?? {};
    if (!types[name]) continue;
    entries.forEach((entry, i) => {
      checkValues(`seedData.${name}[${i}]`, attributes, entry);
      // Relation targets must be seeded first.
      for (const [field, attribute] of Object.entries(attributes)) {
        if (attribute.type !== 'relation' || !(field in entry)) continue;
        const targetName = /^api::([^.]+)\./.exec(attribute.target)?.[1];
        if (seedOrder.includes(targetName) && seedOrder.indexOf(targetName) > seedOrder.indexOf(name)) {
          errors.push(`seedData: put "${targetName}" before "${name}", because ${name}.${field} points to it`);
        }
        if (attribute.mappedBy) warnings.push(`seedData.${name}[${i}].${field}: set the relation on the other side (${targetName}), which owns it`);
      }
    });
  }

  for (const file of images) {
    if (!exists(path.join(SKILL_DIR, 'assets', 'images', file)) && !exists(path.join(dir, 'seed', 'images', file))) {
      errors.push(`image "${file}" is in neither ${path.join(SKILL_DIR, 'assets', 'images')} nor seed/images/`);
    }
  }

  // Exposure: what the public role can do, and relations it can't follow.
  for (const [name, actions] of Object.entries(template.publicPermissions ?? {})) {
    const schema = types[name];
    if (!schema) {
      if (!projectContentTypeExists(dir, apiUid(name))) errors.push(`publicPermissions "${name}": there is no such content type`);
      continue;
    }
    const allowed = schema.kind === 'singleType' ? ['find', 'update', 'delete'] : ['find', 'findOne', 'create', 'update', 'delete'];
    for (const action of actions) if (!allowed.includes(action)) errors.push(`publicPermissions "${name}": "${action}" is not an action of a ${schema.kind}`);
    if (actions.includes('find')) {
      for (const [field, attribute] of Object.entries(schema.attributes)) {
        if (['email', 'password'].includes(attribute.type) && !attribute.private) {
          warnings.push(`${name}.${field} (${attribute.type}) is readable by anyone. That is fine for a business contact address. For a person's address, add "private": true`);
        }
      }
      for (const field of Object.keys(template.middlewares?.[name]?.populate ?? {})) {
        const attribute = schema.attributes[field];
        if (attribute?.type !== 'relation') continue;
        const targetName = /^api::([^.]+)\./.exec(attribute.target)?.[1];
        if (!(template.publicPermissions?.[targetName] ?? []).includes('find')) {
          warnings.push(`${name}.${field} is dropped from public responses: the Public role can't read ${targetName}. Add "find" for ${targetName}, or remove ${field} from the middleware`);
        }
      }
    }
  }

  if (template.locales?.remove?.includes(template.locales?.default)) errors.push('locales: the default locale cannot be removed');
  return { errors, warnings, images: [...images] };
}

const toTs = (value, indent = 0) => {
  // A JavaScript object literal (not JSON): unquoted keys where possible.
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) return `[${value.map((v) => toTs(v, indent)).join(', ')}]`;
  if (value && typeof value === 'object') {
    const lines = Object.entries(value).map(([k, v]) => `${pad}  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${toTs(v, indent + 1)},`);
    return `{\n${lines.join('\n')}\n${pad}}`;
  }
  return typeof value === 'string' ? `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : JSON.stringify(value);
};

function filesFor(template, opts) {
  const files = {};
  const json = (obj) => `${JSON.stringify(obj, null, 2)}\n`;

  for (const [name, schema] of Object.entries(template.contentTypes)) {
    const uid = apiUid(name);
    const base = path.join('src', 'api', name);
    const populate = template.middlewares?.[name]?.populate;
    files[path.join(base, 'content-types', name, 'schema.json')] = json({ pluginOptions: {}, options: { draftAndPublish: true }, ...schema });
    files[path.join(base, 'controllers', `${name}.ts`)] = `import { factories } from '@strapi/strapi';\n\nexport default factories.createCoreController('${uid}');\n`;
    files[path.join(base, 'services', `${name}.ts`)] = `import { factories } from '@strapi/strapi';\n\nexport default factories.createCoreService('${uid}');\n`;
    if (populate) {
      const actions = schema.kind === 'singleType' ? ['find'] : ['find', 'findOne'];
      files[path.join(base, 'routes', `${name}.ts`)] =
        `import { factories } from '@strapi/strapi';\n\nexport default factories.createCoreRouter('${uid}', {\n  config: {\n` +
        actions.map((a) => `    ${a}: {\n      middlewares: ['api::${name}.default-populate'],\n    },\n`).join('') +
        `  },\n});\n`;
      files[path.join(base, 'middlewares', 'default-populate.ts')] =
        `import type { Core } from '@strapi/strapi';\n\n` +
        `// What the REST API returns for ${name} when the request has no populate parameter.\n` +
        `const populate = ${toTs(populate)};\n\n` +
        `const defaultPopulate: Core.MiddlewareFactory = () => {\n` +
        `  return async (ctx, next) => {\n` +
        `    const query = ctx.query as Record<string, unknown>;\n` +
        `    if (!query.populate) {\n` +
        `      query.populate = populate;\n` +
        `    }\n` +
        `    await next();\n` +
        `  };\n` +
        `};\n\n` +
        `export default defaultPopulate;\n`;
    } else {
      files[path.join(base, 'routes', `${name}.ts`)] = `import { factories } from '@strapi/strapi';\n\nexport default factories.createCoreRouter('${uid}');\n`;
    }
  }

  for (const [category, list] of Object.entries(template.components ?? {})) {
    for (const [name, schema] of Object.entries(list)) {
      files[path.join('src', 'components', category, `${name}.json`)] = json({ options: {}, ...schema });
    }
  }

  files[path.join('src', 'template-seed.ts')] = fs.readFileSync(path.join(SKILL_DIR, 'files', 'template-seed.ts'), 'utf8');
  files[SEED_FILE] = json({
    template: template.name ?? 'custom',
    locales: template.locales,
    publicPermissions: opts.private ? {} : template.publicPermissions,
    seedData: template.seedData,
  });
  return files;
}

const DEFAULT_BOOTSTRAP = /bootstrap\(\/\*\s*\{\s*strapi\s*\}\s*\*\/\)\s*\{\s*\},?/;

function apply(templateArg, dir, opts) {
  const project = path.resolve(dir);
  const info = inspect(project);
  if (info.state === 'strapi4-or-older') {
    fail(`${project} is a Strapi ${info.version} project. This skill covers Strapi 5 only. To upgrade it, the user can run: npx @strapi/upgrade major`);
  }
  if (info.state !== 'strapi5') fail(`${project} is not a Strapi project (found: ${info.state}). Create the Strapi 5 project first.`);

  const { file: templateFile, template } = loadTemplate(templateArg);
  const { errors, warnings, images } = validate(template, project);
  warnings.forEach((w) => console.log(`WARNING: ${w}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`ERROR: ${e}`));
    fail(`the template has ${errors.length} error(s). Nothing was written.`);
  }

  const files = filesFor(template, opts);
  if (path.resolve(project, TEMPLATE_COPY) !== templateFile) files[TEMPLATE_COPY] = `${JSON.stringify(template, null, 2)}\n`;

  // Never overwrite: a file that exists must already have the same content.
  const conflicts = [];
  const toWrite = [];
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(project, rel);
    if (!exists(target)) toWrite.push(rel);
    else if (fs.readFileSync(target, 'utf8') !== content) conflicts.push(rel);
  }
  const imagesToCopy = images.filter((img) => !exists(path.join(project, 'seed', 'images', img)));

  const indexFile = path.join(project, 'src', 'index.ts');
  const indexSource = exists(indexFile) ? fs.readFileSync(indexFile, 'utf8') : '';
  const indexWired = indexSource.includes('seedFromTemplate');
  const indexDefault = DEFAULT_BOOTSTRAP.test(indexSource) && indexSource.includes('defineApp');

  if (conflicts.length) {
    conflicts.forEach((c) => console.error(`CONFLICT: ${c} exists with other content`));
    fail(`${conflicts.length} file(s) would be overwritten. Nothing was written. Rename the clashing content types or components in the template, or apply it to a new project.`);
  }

  for (const rel of toWrite) {
    fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
    fs.writeFileSync(path.join(project, rel), files[rel]);
  }
  for (const img of imagesToCopy) {
    fs.mkdirSync(path.join(project, 'seed', 'images'), { recursive: true });
    fs.copyFileSync(path.join(SKILL_DIR, 'assets', 'images', img), path.join(project, 'seed', 'images', img));
  }

  let indexNote;
  if (indexWired) indexNote = 'src/index.ts already calls seedFromTemplate.';
  else if (indexDefault) {
    const patched = indexSource
      .replace(/^(import \{ defineApp \} from '@strapi\/strapi';)/m, `$1\nimport { seedFromTemplate } from './template-seed';`)
      .replace(DEFAULT_BOOTSTRAP, 'async bootstrap({ strapi }) {\n    await seedFromTemplate(strapi);\n  },');
    fs.writeFileSync(indexFile, patched);
    indexNote = 'src/index.ts now calls seedFromTemplate(strapi) in bootstrap.';
  } else {
    indexNote =
      'ACTION NEEDED: src/index.ts has its own code, so it was not changed. Add, without removing anything:\n' +
      "  import { seedFromTemplate } from './template-seed';\n" +
      '  and, inside bootstrap({ strapi }), make it async and add: await seedFromTemplate(strapi);';
  }

  const written = toWrite.length + imagesToCopy.length;
  console.log(written === 0 ? 'Nothing to write: this template is already applied.' : `Wrote ${toWrite.length} files and ${imagesToCopy.length} images.`);
  console.log(indexNote);
  console.log(`Content types: ${Object.entries(template.contentTypes).map(([n, s]) => `${n} (${s.kind})`).join(', ')}`);
  console.log(`Default populate middleware: ${Object.keys(template.middlewares ?? {}).join(', ') || 'none'}`);
  if (opts.private) console.log('Public API: closed (--private). Create a read-only token with: token create');
  else {
    console.log('Public API:');
    for (const [name, actions] of Object.entries(template.publicPermissions)) {
      const kind = template.contentTypes[name]?.kind;
      const writes = actions.filter((a) => ['create', 'update', 'delete'].includes(a));
      console.log(`  ${name}: ${actions.filter((a) => !(kind === 'singleType' && a === 'findOne')).join(', ')}${writes.length ? `  <- anyone can ${writes.join(', ')} ${name} entries without a token` : ''}`);
    }
  }
}

/* ---------------------------------------------------------------- env, port, wait */

function readEnv(project) {
  const file = path.join(project, '.env');
  if (!exists(file)) return {};
  return Object.fromEntries(
    fs.readFileSync(file, 'utf8').split('\n').filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1).replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1')];
    })
  );
}

function setEnv(project, key, value) {
  const file = path.join(project, '.env');
  let text = exists(file) ? fs.readFileSync(file, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (value === null) text = text.replace(new RegExp(`^${key}=.*\\n?`, 'm'), '');
  else if (re.test(text)) text = text.replace(re, `${key}=${value}`);
  else text = `${text.replace(/\n*$/, '\n')}${key}=${value}\n`;
  fs.writeFileSync(file, text);
}

const portIsFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '0.0.0.0');
  });

async function port(dir) {
  const project = path.resolve(dir);
  let candidate = 1337;
  while (!(await portIsFree(candidate))) candidate += 1;
  setEnv(project, 'PORT', String(candidate));
  console.log(candidate === 1337 ? 'PORT=1337 (free)' : `PORT=${candidate} (1337 is used by another app; it was left running)`);
}

const baseUrl = (project) => `http://localhost:${readEnv(project).PORT || 1337}`;

async function wait(dir, opts) {
  const project = path.resolve(dir);
  const log = path.resolve(project, opts.log ?? 'strapi.log');
  const deadline = Date.now() + Number(opts.timeout ?? 180) * 1000;
  const tail = () => (exists(log) ? fs.readFileSync(log, 'utf8').split('\n').slice(-30).join('\n') : '(no log file)');
  while (Date.now() < deadline) {
    const text = exists(log) ? fs.readFileSync(log, 'utf8') : '';
    if (/\[ERROR\]|already used|error TS\d+|Strapi is stopped/.test(text)) {
      console.error(tail());
      fail(/already used/.test(text)
        ? 'Another app took the port. Run "port" again, then start Strapi and wait again.'
        : 'Strapi did not start. Fix the error above, then start it and wait again.');
    }
    try {
      const res = await fetch(`${baseUrl(project)}/_health`);
      // Ready only when the log says this project started, so another app on the port can't pass.
      if (res.status === 204 && /Strapi started successfully/.test(text)) {
        console.log(`Strapi is ready on ${baseUrl(project)}`);
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.error(tail());
  fail(`Strapi did not answer within ${opts.timeout ?? 180} s.`);
}

/* ---------------------------------------------------------------- verify */

/** The working folder of the process listening on a port, or null if lsof can't tell. */
function portOwner(port) {
  try {
    const pid = execSync(`lsof -ti tcp:${Number(port)} -sTCP:LISTEN`, { encoding: 'utf8' }).trim().split('\n')[0];
    if (!pid) return null;
    const cwd = execSync(`lsof -a -p ${Number(pid)} -d cwd -Fn`, { encoding: 'utf8' }).split('\n').find((l) => l.startsWith('n'));
    return cwd ? cwd.slice(1) : null;
  } catch {
    return null;
  }
}

const NEEDS_POPULATE = ['relation', 'media', 'component', 'dynamiczone'];

/**
 * Fields of a seeded entry the API must return. Plain fields always come back. Relations, media
 * and components come back only when populated: here, by the default-populate middleware.
 */
function expectedFields(entry, schema, populated) {
  return Object.keys(entry).filter((field) => {
    const attribute = schema.attributes[field];
    if (!attribute || attribute.private || field.startsWith('_')) return false;
    return !NEEDS_POPULATE.includes(attribute.type) || populated.includes(field);
  });
}

async function verify(dir) {
  const project = path.resolve(dir);
  const seedFile = path.join(project, SEED_FILE);
  const url = baseUrl(project);
  const results = [];
  let sample = null;
  const check = (ok, what) => {
    results.push({ ok, what });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  };

  const owner = portOwner(readEnv(project).PORT || 1337);
  if (owner && fs.realpathSync(owner) !== fs.realpathSync(project)) {
    check(false, `the app on port ${readEnv(project).PORT || 1337} runs from ${owner}, not from this project. Run "port", start this project and "wait" first`);
    return finish(results);
  }
  const health = await fetch(`${url}/_health`).then((r) => r.status).catch(() => 'no answer');
  check(health === 204, `GET /_health answers 204 (got ${health})`);
  if (!exists(seedFile)) {
    const admin = await fetch(`${url}/admin`).then((r) => r.status).catch(() => 'no answer');
    check(admin === 200, `GET /admin answers 200 (got ${admin}); no seed/data.json, so no content checks`);
    return finish(results);
  }

  const config = readJson(seedFile);
  const templateFile = path.join(project, TEMPLATE_COPY);
  const template = exists(templateFile) ? readJson(templateFile) : null;
  const token = readEnv(project).STRAPI_API_TOKEN;
  for (const [name, entries] of Object.entries(config.seedData ?? {})) {
    if (name.startsWith('_') || !Array.isArray(entries)) continue;
    const schemaFile = path.join(project, 'src', 'api', name, 'content-types', name, 'schema.json');
    if (!exists(schemaFile)) {
      check(false, `${name}: no schema at ${path.relative(project, schemaFile)}`);
      continue;
    }
    const schema = readJson(schemaFile);
    const single = schema.kind === 'singleType';
    const route = `/api/${single ? schema.info.singularName : schema.info.pluralName}`;
    const isPublic = (config.publicPermissions?.[name] ?? []).includes('find');

    const anonymous = await fetch(`${url}${route}`);
    let body;
    if (isPublic) {
      check(anonymous.status === 200, `GET ${route} without a token answers 200 (got ${anonymous.status})`);
      body = anonymous.status === 200 ? await anonymous.json() : null;
    } else {
      check(anonymous.status === 403, `GET ${route} without a token answers 403, because it is not public (got ${anonymous.status})`);
      if (!token) continue;
      const withToken = await fetch(`${url}${route}`, { headers: { Authorization: `Bearer ${token}` } });
      check(withToken.status === 200, `GET ${route} with the read-only token answers 200 (got ${withToken.status})`);
      body = withToken.status === 200 ? await withToken.json() : null;
    }
    if (!body) continue;

    const items = single ? (body.data ? [body.data] : []) : body.data ?? [];
    const expected = single ? 1 : entries.length;
    check(items.length >= expected, `${route} returns ${items.length} ${single ? 'entry' : 'entries'} (seeded ${expected})`);
    if (!items.length) continue;
    check(items.every((i) => i.documentId && !('attributes' in i)), `${route} uses the flat Strapi 5 shape (documentId, no attributes)`);

    // The first seeded entry: every field it sets must come back filled in, including relations,
    // media and components. With no populate parameter, only the default-populate middleware can do that.
    const first = entries[0];
    const key = ['slug', 'name', 'title'].find((k) => typeof first[k] === 'string');
    const item = key ? items.find((i) => i[key] === first[key]) : items[0];
    check(Boolean(item), `${route} contains the seeded entry${key ? ` ${key}=${first[key]}` : ''}`);
    if (!item) continue;
    const populated = Object.keys(template?.middlewares?.[name]?.populate ?? {});
    const missing = expectedFields(first, schema, populated).filter((field) => {
      const value = item[field];
      if (value === undefined || value === null) return true;
      return Array.isArray(value) && Array.isArray(first[field]) && first[field].length > 0 && value.length === 0;
    });
    check(missing.length === 0, `${route}: every seeded field is in the response${missing.length ? `, missing: ${missing.join(', ')}` : ''}`);
    const privateLeaks = Object.entries(schema.attributes).filter(([f, a]) => a.private && f in item).map(([f]) => f);
    if (privateLeaks.length) check(false, `${route}: private fields are exposed: ${privateLeaks.join(', ')}`);
    // A call to show the user: the first collection type with a populate middleware wins.
    if (!single && key && (!sample || (populated.length && !sample.populated))) {
      const auth = isPublic ? '' : `-H "Authorization: Bearer $(grep '^STRAPI_API_TOKEN=' .env | cut -d= -f2-)" `;
      sample = { populated: populated.length > 0, command: `curl -sg ${auth}"${url}${route}?filters[${key}][\\$eq]=${encodeURIComponent(first[key])}"` };
    }
  }
  return finish(results, sample);
}

function finish(results, sample) {
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (sample && !failed) console.log(`\nTo show the user one entry, run this from the project folder:\n${sample.command}`);
  process.exit(failed ? 1 : 0);
}

/* ---------------------------------------------------------------- token */

async function token(action, dir) {
  const project = path.resolve(dir);
  if (!['create', 'delete'].includes(action)) fail('use: token create <dir> | token delete <dir>');
  if (inspect(project).state !== 'strapi5') fail(`${project} is not a Strapi 5 project`);
  process.chdir(project);
  const projectRequire = createRequire(path.join(project, 'package.json'));
  const { compileStrapi, createStrapi } = projectRequire('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  app.log.level = 'error';
  const tokens = app.service('admin::api-token');
  const existing = await tokens.getByName(TOKEN_NAME);
  if (existing) await tokens.revoke(existing.id);
  if (action === 'create') {
    const { accessKey } = await tokens.create({
      kind: 'content-api',
      name: TOKEN_NAME,
      description: 'Read-only token created by the strapi-configuration skill',
      type: 'read-only',
      lifespan: null,
    });
    setEnv(project, 'STRAPI_API_TOKEN', accessKey);
    console.log('Created a read-only API token. It is in .env as STRAPI_API_TOKEN (not printed).');
  } else {
    setEnv(project, 'STRAPI_API_TOKEN', null);
    console.log(existing ? 'Deleted the read-only API token and removed STRAPI_API_TOKEN from .env.' : 'There was no token to delete.');
  }
  await app.destroy();
  process.exit(0);
}

/* ---------------------------------------------------------------- main */

const [command, ...rest] = process.argv.slice(2);
const flags = {};
const args = [];
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i].startsWith('--')) {
    const key = rest[i].slice(2);
    if (rest[i + 1] && !rest[i + 1].startsWith('--')) flags[key] = rest[(i += 1)];
    else flags[key] = true;
  } else args.push(rest[i]);
}

try {
  switch (command) {
    case 'inspect':
      console.log(JSON.stringify(inspect(args[0] ?? '.'), null, 2));
      break;
    case 'apply':
      if (args.length < 2) fail('use: apply <preset or template.json> <project dir> [--private]');
      apply(args[0], args[1], { private: Boolean(flags.private) });
      break;
    case 'port':
      await port(args[0] ?? '.');
      break;
    case 'wait':
      await wait(args[0] ?? '.', flags);
      break;
    case 'verify':
      await verify(args[0] ?? '.');
      break;
    case 'token':
      await token(args[0], args[1] ?? '.');
      break;
    default:
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 17).join('\n'));
      process.exit(command ? 1 : 0);
  }
} catch (error) {
  fail(error.stack ?? error.message);
}
