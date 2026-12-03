import { Router } from 'express';

import { withPublic } from '../../db/tenant.js';

export const themesRouter = Router();

interface ThemeRow {
  theme_code: string;
  name_fr: string;
  name_en: string;
  hue: string;
}

/** Active themes of the catalogue (D0_PUBLIC), for the appearance page (USR section 10). */
themesRouter.get('/themes', async (_req, res) => {
  const result = await withPublic((db) =>
    db.query<ThemeRow>(
      'SELECT theme_code, name_fr, name_en, hue FROM themes WHERE is_active ORDER BY sort_order',
    ),
  );
  res.json({
    items: result.rows.map((row) => ({
      code: row.theme_code,
      nameFr: row.name_fr,
      nameEn: row.name_en,
      hue: Number(row.hue),
    })),
  });
});
