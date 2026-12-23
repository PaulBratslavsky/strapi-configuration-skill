/**
 * Seeds a Strapi 5 project from seed/data.json. Written by the strapi-configuration skill.
 *
 * bootstrap() in src/index.ts calls seedFromTemplate(strapi) at every start. Each step checks
 * what exists first, so a restart never duplicates content:
 * 1. Locales: creates the missing ones, sets the default, and removes a locale only when no
 *    entry uses it.
 * 2. Content: seeds a content type only when it has no entry in the default locale yet.
 * 3. Public permissions: grants only the actions that are missing.
 *
 * In seed/data.json, a relation value is a filter that finds the target entry, for example
 * { "slug": "technology" } or a list of them. A media value is { "file": "photo-1.png", "alt": "…" }
 * or a list of them, read from seed/images/.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Core, UID } from '@strapi/strapi';

type Entry = Record<string, any>;

interface SeedConfig {
  locales?: { default?: string; others?: string[]; remove?: string[] };
  publicPermissions?: Record<string, string[]>;
  seedData?: Record<string, Entry[]>;
}

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};

const apiUid = (name: string) => `api::${name}.${name}` as UID.ContentType;

const isLocalized = (model: any) => model?.pluginOptions?.i18n?.localized === true;

async function setupLocales(strapi: Core.Strapi, config: SeedConfig['locales']) {
  if (!config) return;
  const locales = strapi.plugin('i18n').service('locales');
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  const wanted = [config.default, ...(config.others ?? [])].filter(Boolean) as string[];

  for (const code of wanted) {
    if (!(await locales.findByCode(code))) {
      await locales.create({ code, name: `${names.of(code) ?? code} (${code})` });
      strapi.log.info(`[seed] created locale ${code}`);
    }
  }

  if (config.default && (await locales.getDefaultLocale()) !== config.default) {
    await locales.setDefaultLocale({ code: config.default });
    strapi.log.info(`[seed] default locale is now ${config.default}`);
  }

  // Deleting a locale deletes its content, so only an unused locale is removed.
  for (const code of config.remove ?? []) {
    if (code === config.default) continue;
    const locale = await locales.findByCode(code);
    if (!locale) continue;
    if (await localeHasContent(strapi, code)) {
      strapi.log.warn(`[seed] kept locale ${code}: some entries use it`);
      continue;
    }
    await locales.delete({ id: locale.id });
    strapi.log.info(`[seed] removed locale ${code}`);
  }
}

async function localeHasContent(strapi: Core.Strapi, code: string) {
  for (const [uid, model] of Object.entries(strapi.contentTypes)) {
    if (!uid.startsWith('api::') || !isLocalized(model)) continue;
    if ((await strapi.documents(uid as UID.ContentType).count({ locale: code })) > 0) return true;
  }
  return false;
}

async function uploadOnce(strapi: Core.Strapi, value: any): Promise<number | null> {
  const fileName = typeof value === 'string' ? value : value?.file;
  if (!fileName) return null;

  // The file name is the guard: an image is uploaded once, then reused.
  const existing = await strapi.db.query('plugin::upload.file').findOne({ where: { name: fileName } });
  if (existing) return existing.id;

  const filepath = path.join(strapi.dirs.app.root, 'seed', 'images', fileName);
  if (!fs.existsSync(filepath)) {
    strapi.log.warn(`[seed] missing image seed/images/${fileName}, field left empty`);
    return null;
  }

  const [file] = await strapi
    .plugin('upload')
    .service('upload')
    .upload({
      data: { fileInfo: { name: fileName, alternativeText: value?.alt ?? '' } },
      files: {
        filepath,
        originalFilename: fileName,
        mimetype: MIME_TYPES[path.extname(fileName).toLowerCase()] ?? 'application/octet-stream',
        size: fs.statSync(filepath).size,
      },
    });
  return file.id;
}

async function findDocumentId(strapi: Core.Strapi, target: string, filters: Entry, locale: string) {
  const params: Entry = { filters };
  if (isLocalized(strapi.contentTypes[target as UID.ContentType])) params.locale = locale;
  const found = await strapi.documents(target as UID.ContentType).findFirst(params);
  if (!found) strapi.log.warn(`[seed] no ${target} matches ${JSON.stringify(filters)}`);
  return found?.documentId ?? null;
}

/** Turns relation filters and image names into the ids Strapi expects. */
async function resolve(strapi: Core.Strapi, attributes: Entry, values: Entry, locale: string) {
  const data: Entry = {};

  for (const [key, value] of Object.entries(values)) {
    const attribute = attributes[key];
    if (!attribute) {
      strapi.log.warn(`[seed] skipped unknown field ${key}`);
      continue;
    }

    switch (attribute.type) {
      case 'media': {
        if (Array.isArray(value)) {
          const ids = [];
          for (const item of value) {
            const id = await uploadOnce(strapi, item);
            if (id) ids.push(id);
          }
          data[key] = ids;
        } else {
          data[key] = await uploadOnce(strapi, value);
        }
        break;
      }
      case 'relation': {
        if (Array.isArray(value)) {
          const ids = [];
          for (const filters of value) {
            const id = await findDocumentId(strapi, attribute.target, filters, locale);
            if (id) ids.push(id);
          }
          data[key] = ids;
        } else if (value) {
          data[key] = await findDocumentId(strapi, attribute.target, value, locale);
        }
        break;
      }
      case 'component': {
        const componentAttributes = strapi.components[attribute.component as UID.Component].attributes;
        data[key] = Array.isArray(value)
          ? await Promise.all(value.map((item) => resolve(strapi, componentAttributes, item, locale)))
          : await resolve(strapi, componentAttributes, value, locale);
        break;
      }
      case 'dynamiczone': {
        data[key] = [];
        for (const { __component, ...item } of value) {
          const componentAttributes = strapi.components[__component as UID.Component].attributes;
          data[key].push({ __component, ...(await resolve(strapi, componentAttributes, item, locale)) });
        }
        break;
      }
      default:
        data[key] = value;
    }
  }

  return data;
}

async function seedContent(strapi: Core.Strapi, seedData: NonNullable<SeedConfig['seedData']>) {
  const defaultLocale: string = await strapi.plugin('i18n').service('locales').getDefaultLocale();

  // Types are seeded in file order, so relation targets come first.
  for (const [name, entries] of Object.entries(seedData)) {
    if (name.startsWith('_') || !Array.isArray(entries)) continue;
    const uid = apiUid(name);
    const model = strapi.contentTypes[uid];
    if (!model) {
      strapi.log.warn(`[seed] skipped ${name}: there is no content type ${uid}`);
      continue;
    }

    const documents = strapi.documents(uid);
    const localized = isLocalized(model);
    const localeParam = localized ? { locale: defaultLocale } : {};
    const statusParam = model.options?.draftAndPublish === false ? {} : { status: 'published' as const };

    // One guard per type: a type that already has entries is left alone.
    if ((await documents.count(localeParam)) > 0) continue;

    const list = model.kind === 'singleType' ? entries.slice(0, 1) : entries;
    for (const entry of list) {
      const { _localizations, ...fields } = entry;
      const data = await resolve(strapi, model.attributes, fields, defaultLocale);
      const created = await documents.create({ ...localeParam, ...statusParam, data } as any);

      // Other languages of the same entry, for a localized type only.
      if (localized && _localizations) {
        for (const [locale, values] of Object.entries(_localizations as Record<string, Entry>)) {
          const localeData = await resolve(strapi, model.attributes, values, locale);
          await documents.update({ documentId: created.documentId, locale, ...statusParam, data: localeData } as any);
        }
      }
    }
    strapi.log.info(`[seed] ${name}: ${list.length} ${list.length === 1 ? 'entry' : 'entries'}`);
  }
}

async function setPublicPermissions(strapi: Core.Strapi, permissions: Record<string, string[]>) {
  const publicRole = await strapi.db
    .query('plugin::users-permissions.role')
    .findOne({ where: { type: 'public' } });
  if (!publicRole) return;

  for (const [name, actions] of Object.entries(permissions)) {
    const model = strapi.contentTypes[apiUid(name)];
    // Strapi stores an action for a type that doesn't exist without an error, so check first.
    if (!model) {
      strapi.log.warn(`[seed] no public permission for ${name}: there is no content type ${apiUid(name)}`);
      continue;
    }
    for (const action of actions) {
      // A single type has no findOne action.
      if (model.kind === 'singleType' && action === 'findOne') continue;
      const fullAction = `${apiUid(name)}.${action}`;
      const exists = await strapi.db
        .query('plugin::users-permissions.permission')
        .findOne({ where: { action: fullAction, role: publicRole.id } });
      if (!exists) {
        await strapi.db
          .query('plugin::users-permissions.permission')
          .create({ data: { action: fullAction, role: publicRole.id } });
      }
    }
  }
}

export async function seedFromTemplate(strapi: Core.Strapi) {
  const file = path.join(strapi.dirs.app.root, 'seed', 'data.json');
  if (!fs.existsSync(file)) return;
  const config: SeedConfig = JSON.parse(fs.readFileSync(file, 'utf8'));

  await setupLocales(strapi, config.locales);
  await seedContent(strapi, config.seedData ?? {});
  await setPublicPermissions(strapi, config.publicPermissions ?? {});
}
