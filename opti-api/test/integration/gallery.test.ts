import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer, type Server as TcpServer } from 'node:net';

import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness } from './harness.js';

const h = new Harness();
const DIRECTOR = 'GAL:DIRECTOR';
const ACCOUNTANT = 'GAL:ACCOUNTANT';
const TEACHER = 'GAL:TEACHER';
const DRIVER = 'GAL:DRIVER';
let clamd: TcpServer;

// Stands in for clamd: every stream is clean.
function fakeClamd(): TcpServer {
  return createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).subarray(-4).equals(Buffer.alloc(4))) socket.end('stream: OK\0');
    });
  }).listen(3399, '127.0.0.1');
}

const picture = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg()
    .toBuffer();

type Photo = {
  galleryPhotoId: string;
  className: string | null;
  caption: string | null;
  photo: { url: string } | null;
};

const list = async (who: string, query = ''): Promise<{ status: number; items: Photo[] }> => {
  const reply = await h.call('GET', `/gallery/photos?yearId=${h.id('year')}${query}`, who);
  return { status: reply.status, items: (reply.body.items as Photo[] | undefined) ?? [] };
};

beforeAll(async () => {
  await rm('./storage-test', { recursive: true, force: true });
  clamd = fakeClamd();
  await h.start();
  await h.open('GAL', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER', 'DRIVER']);
  await h.open('GAX', ['DIRECTOR']);
  await h.structure('GAL', ['CP A', 'CP B']);
});

afterAll(async () => {
  await h.stop();
  await new Promise<void>((resolve) => clamd.close(() => resolve()));
});

describe('TP-53 gallery of the school (US-06)', () => {
  it('publishes a photo for the school or a class, reduced and without its metadata', async () => {
    const school = await h.upload(
      '/gallery/photos',
      DIRECTOR,
      { yearId: h.id('year'), caption: 'Rentree des classes', takenOn: '2026-10-01' },
      await picture(3000, 2000),
    );
    expect(school.status).toBe(201);
    const classPhoto = await h.upload(
      '/gallery/photos',
      DIRECTOR,
      { yearId: h.id('year'), classId: h.id('class:CP A') },
      await picture(800, 600),
    );
    expect(classPhoto.status).toBe(201);
    h.ids.classPhoto = classPhoto.body.galleryPhotoId as string;
    const stored = await h.db('GAL', (db) =>
      db.query<{ object_key: string; content_type: string }>(
        `SELECT a.object_key, a.content_type FROM attachments a
           JOIN gallery_photos p ON p.attachment_id = a.attachment_id
          WHERE p.caption = 'Rentree des classes'`,
      ),
    );
    expect(stored.rows[0]?.content_type).toBe('image/jpeg');
    // The picture kept is reduced to 1600 px on its longest side.
    const kept = await sharp(join('./storage-test', stored.rows[0]?.object_key ?? '')).metadata();
    expect([kept.width, kept.height]).toEqual([1600, 1067]);
  });

  it('refuses a file that is not a picture, a class of another year, and who may not publish', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%test\n');
    expect(
      (await h.upload('/gallery/photos', DIRECTOR, { yearId: h.id('year') }, pdf, 'a.pdf')).body
        .code,
    ).toBe('PICTURE_TYPE_REFUSED');
    expect(
      (
        await h.upload(
          '/gallery/photos',
          DIRECTOR,
          { yearId: h.id('year'), classId: '11111111-1111-4111-8111-111111111111' },
          await picture(100, 100),
        )
      ).body.code,
    ).toBe('CLASS_UNKNOWN');
    expect(
      (
        await h.upload(
          '/gallery/photos',
          ACCOUNTANT,
          { yearId: h.id('year') },
          await picture(100, 100),
        )
      ).status,
    ).toBe(403);
  });

  it('shows the photos with a signed link, filtered by class, to who may read them', async () => {
    const all = await list(TEACHER);
    expect(all.status).toBe(200);
    expect(all.items).toHaveLength(2);
    expect(all.items.every((item) => item.photo?.url)).toBe(true);
    const ofClass = await list(ACCOUNTANT, `&classId=${h.id('class:CP A')}`);
    expect(ofClass.items.map((item) => item.className)).toEqual(['CP A']);
    const ofSchool = await list(ACCOUNTANT, '&scope=SCHOOL');
    expect(ofSchool.items.map((item) => item.caption)).toEqual(['Rentree des classes']);
    expect((await list(DRIVER)).status).toBe(403);
    expect((await list('GAX:DIRECTOR')).items).toEqual([]);
    const audit = await h.db('GAL', (db) =>
      db.query(
        `SELECT 1 FROM audit_logs WHERE description = 'Download links issued for gallery_photo'`,
      ),
    );
    expect(audit.rowCount).toBe(3);
  });

  it('keeps the photos of the gallery off the generic file routes', async () => {
    const generic = await h.upload(
      '/files',
      DIRECTOR,
      { dataClass: 'staff', entity: 'gallery_photo', entityId: h.id('classPhoto') },
      await picture(100, 100),
    );
    expect(generic.body.code).toBe('FILE_ENTITY_RESERVED');
    const attachment = await h.db('GAL', (db) =>
      db.query<{ attachment_id: string }>(
        'SELECT attachment_id FROM gallery_photos WHERE gallery_photo_id = $1',
        [h.id('classPhoto')],
      ),
    );
    const removed = await h.call(
      'DELETE',
      `/files/${attachment.rows[0]?.attachment_id ?? ''}`,
      DIRECTOR,
    );
    expect(removed.body.code).toBe('FILE_ENTITY_RESERVED');
  });

  it('withdraws a photo with a reason: it leaves the gallery, the history stays', async () => {
    const path = `/gallery/photos/${h.id('classPhoto')}/withdraw`;
    expect((await h.call('POST', path, DIRECTOR, {})).status).toBe(400);
    expect((await h.call('POST', path, DIRECTOR, { reason: 'Autorisation retiree' })).status).toBe(
      204,
    );
    expect((await list(TEACHER)).items).toHaveLength(1);
    const kept = await h.db('GAL', (db) =>
      db.query<{ is_active: boolean; withdraw_reason: string; file_active: boolean }>(
        `SELECT p.is_active, p.withdraw_reason, a.is_active AS file_active
           FROM gallery_photos p JOIN attachments a ON a.attachment_id = p.attachment_id
          WHERE p.gallery_photo_id = $1`,
        [h.id('classPhoto')],
      ),
    );
    expect(kept.rows[0]).toEqual({
      is_active: false,
      withdraw_reason: 'Autorisation retiree',
      file_active: false,
    });
    expect((await h.call('POST', path, DIRECTOR, { reason: 'Encore' })).status).toBe(404);
    const texts = await h.db('GAL', (db) =>
      db.query<{ text: string }>(
        `SELECT concat(description, before_state::text, after_state::text) AS text
           FROM audit_logs WHERE entity = 'gallery_photos'`,
      ),
    );
    for (const row of texts.rows) expect(row.text).not.toMatch(/Rentree/);
  });
});
