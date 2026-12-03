import sharp from 'sharp';

import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { forgetSchool, type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { detectFileType } from '../../common/storage/file-type.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { type DownloadLink, downloadLink, removeFile, uploadFile } from '../files/file.service.js';
import { type BrandTokens, deriveBrandTokens } from './brand.js';

export const LOGO_SIZE = 256;
// A picture larger than this is refused before it is decoded (decompression bomb).
const MAX_PIXELS = 40_000_000;

export interface SchoolProfile {
  displayName: string;
  defaultTheme: string;
  /** Empty: every theme of the catalogue is offered. */
  allowedThemes: string[];
  brandColor: string | null;
  brandTokens: BrandTokens | null;
  hasLogo: boolean;
  /** GENERATED: the school numbers its students; FREE: the number is typed at enrollment. */
  registrationNumberMode: RegistrationNumberMode;
}

export type RegistrationNumberMode = 'GENERATED' | 'FREE';

interface ProfileRow {
  school_profile_id: string;
  display_name: string;
  default_theme: string;
  allowed_themes: string[];
  brand_color: string | null;
  brand_tokens: BrandTokens | null;
  logo_attachment_id: string | null;
  registration_number_mode: RegistrationNumberMode;
}

async function findProfile(db: Db, lock = false): Promise<ProfileRow> {
  const result = await db.query<ProfileRow>(
    `SELECT school_profile_id, display_name, default_theme, allowed_themes, brand_color,
            brand_tokens, logo_attachment_id, registration_number_mode
       FROM school_profile ${lock ? 'FOR UPDATE' : ''}`,
  );
  const row = result.rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404);
  return row;
}

const toProfile = (row: ProfileRow): SchoolProfile => ({
  displayName: row.display_name,
  defaultTheme: row.default_theme,
  allowedThemes: row.allowed_themes,
  brandColor: row.brand_color,
  brandTokens: row.brand_tokens,
  hasLogo: row.logo_attachment_id !== null,
  registrationNumberMode: row.registration_number_mode,
});

/** Identity of the school (US-45, US-46). */
export const getProfile = (school: SchoolContext): Promise<SchoolProfile> =>
  withTenant(school, async (db) => toProfile(await findProfile(db)));

export interface ProfileChange {
  displayName?: string;
  defaultTheme?: string;
  allowedThemes?: string[];
  registrationNumberMode?: RegistrationNumberMode;
}

/**
 * Name, default theme and offered themes of the school. The themes must be in the catalogue of
 * the platform, and the default one among those the school offers.
 */
export async function updateProfile(
  school: SchoolContext,
  actor: Actor,
  change: ProfileChange,
  correlationId: string,
): Promise<SchoolProfile> {
  const profile = await withTenant(school, async (db) => {
    const before = await findProfile(db, true);
    const next = {
      displayName: change.displayName?.trim() ?? before.display_name,
      defaultTheme: change.defaultTheme ?? before.default_theme,
      allowedThemes: [...new Set(change.allowedThemes ?? before.allowed_themes)],
      registrationNumberMode: change.registrationNumberMode ?? before.registration_number_mode,
    };
    const wanted = [...new Set([next.defaultTheme, ...next.allowedThemes])];
    const known = await db.query(
      'SELECT 1 FROM public.themes WHERE is_active AND theme_code = ANY($1::varchar[])',
      [wanted],
    );
    if (known.rowCount !== wanted.length) throw new AppError('THEME_UNKNOWN', 400, 'Unknown theme');
    if (next.allowedThemes.length > 0 && !next.allowedThemes.includes(next.defaultTheme))
      throw new AppError('THEME_NOT_ALLOWED', 400, 'The default theme must be offered');

    await db.query(
      `UPDATE school_profile
          SET display_name = $1, default_theme = $2, allowed_themes = $3,
              registration_number_mode = $5, updated_at = now(), updated_by = $4`,
      [
        next.displayName,
        next.defaultTheme,
        next.allowedThemes,
        actor.userId,
        next.registrationNumberMode,
      ],
    );
    // public.schools carries the name and the default theme every session reads.
    await db.query(
      `UPDATE public.schools SET name = $2, default_theme = $3, updated_at = now(), updated_by = $4
        WHERE school_id = $1`,
      [school.schoolId, next.displayName, next.defaultTheme, actor.userId],
    );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'school_profile',
      entityId: before.school_profile_id,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D0_PUBLIC',
      description: 'Identity of the school changed',
      beforeState: {
        displayName: before.display_name,
        defaultTheme: before.default_theme,
        allowedThemes: before.allowed_themes,
        registrationNumberMode: before.registration_number_mode,
      },
      afterState: next,
      correlationId,
    });
    return toProfile(await findProfile(db));
  });
  await forgetSchool(school.schoolId);
  return profile;
}

/**
 * Brand colour of the school (USR section 10): the derived theme is stored with the colour, or
 * the colour is refused with its reason. dryRun answers the tokens without saving, for the
 * preview; null removes the brand theme.
 */
export async function setBrandColor(
  school: SchoolContext,
  actor: Actor,
  input: { color: string | null; dryRun?: boolean },
  correlationId: string,
): Promise<{ brandColor: string | null; brandTokens: BrandTokens | null }> {
  const color = input.color?.toLowerCase() ?? null;
  let tokens: BrandTokens | null = null;
  if (color) {
    const derived = deriveBrandTokens(color);
    if (!derived.ok)
      throw new AppError('BRAND_COLOR_REFUSED', 422, 'Brand colour refused', {
        reason: derived.reason,
      });
    tokens = derived.tokens;
  }
  if (input.dryRun) return { brandColor: color, brandTokens: tokens };
  await withTenant(school, async (db) => {
    const before = await findProfile(db, true);
    await db.query(
      `UPDATE school_profile
          SET brand_color = $1, brand_tokens = $2, updated_at = now(), updated_by = $3`,
      [color, tokens ? JSON.stringify(tokens) : null, actor.userId],
    );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'school_profile',
      entityId: before.school_profile_id,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D0_PUBLIC',
      description: color ? 'Brand colour set' : 'Brand colour removed',
      beforeState: { brandColor: before.brand_color },
      afterState: { brandColor: color },
      correlationId,
    });
  });
  return { brandColor: color, brandTokens: tokens };
}

/** Logo of the school: a PNG or JPEG picture, reduced to 256 px and stored as PNG (US-46). */
export async function setLogo(
  school: SchoolContext,
  actor: Actor,
  file: { name: string; content: Buffer },
  correlationId: string,
): Promise<SchoolProfile> {
  const type = detectFileType(file.content);
  if (!type || !type.contentType.startsWith('image/'))
    throw new AppError('FILE_TYPE_REFUSED', 415, 'The logo must be a PNG or JPEG picture');
  let reduced: Buffer;
  try {
    reduced = await sharp(file.content, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize(LOGO_SIZE, LOGO_SIZE, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    throw new AppError('FILE_TYPE_REFUSED', 415, 'The picture could not be read');
  }
  const before = await withTenant(school, (db) => findProfile(db));
  const attachment = await uploadFile(
    school,
    actor,
    {
      dataClass: 'branding',
      entity: 'school_profile',
      entityId: before.school_profile_id,
      originalName: 'logo.png',
      content: reduced,
    },
    correlationId,
  );
  await withTenant(school, async (db) => {
    await db.query(
      'UPDATE school_profile SET logo_attachment_id = $1, updated_at = now(), updated_by = $2',
      [attachment.attachmentId, actor.userId],
    );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'school_profile',
      entityId: before.school_profile_id,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D0_PUBLIC',
      description: 'Logo of the school replaced',
      correlationId,
    });
  });
  if (before.logo_attachment_id)
    await removeFile(school, actor, before.logo_attachment_id, correlationId);
  return getProfile(school);
}

export async function removeLogo(
  school: SchoolContext,
  actor: Actor,
  correlationId: string,
): Promise<SchoolProfile> {
  const before = await withTenant(school, async (db) => {
    const profile = await findProfile(db, true);
    if (!profile.logo_attachment_id) return profile;
    await db.query(
      'UPDATE school_profile SET logo_attachment_id = NULL, updated_at = now(), updated_by = $1',
      [actor.userId],
    );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'school_profile',
      entityId: profile.school_profile_id,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D0_PUBLIC',
      description: 'Logo of the school removed',
      correlationId,
    });
    return profile;
  });
  if (before.logo_attachment_id)
    await removeFile(school, actor, before.logo_attachment_id, correlationId);
  return getProfile(school);
}

/** Signed link to the logo, for every account of the school; null when it has none. */
export async function logoLink(
  school: SchoolContext,
  actor: Actor,
  correlationId: string,
): Promise<DownloadLink | null> {
  const profile = await withTenant(school, (db) => findProfile(db));
  if (!profile.logo_attachment_id) return null;
  return downloadLink(school, actor, profile.logo_attachment_id, correlationId);
}
