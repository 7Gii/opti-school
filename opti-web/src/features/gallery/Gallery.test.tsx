import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App';
import { router } from '../../app/router';
import { type ApiCall, DIRECTOR, jsonReply, mockApi, signedInAs } from '../../test/session';
import { useYearChoice } from '../structure/structure-api';

const YEARS = [
  {
    schoolYearId: 'y-1',
    label: '2026-2027',
    startsOn: '2026-10-01',
    endsOn: '2027-07-15',
    status: 'OPEN',
    closeReason: null,
    classCount: 1,
  },
];
const PHOTO = {
  galleryPhotoId: 'g-1',
  classId: 'c-1',
  className: 'CP A',
  caption: 'Sortie au jardin',
  takenOn: '2026-11-12',
  publishedAt: '2026-11-13T09:00:00.000Z',
  publishedBy: 'Awa Demo',
  photo: { url: 'http://localhost:3320/files/local-download?t=abc', expiresInSeconds: 900 },
};
const MANAGER = {
  ...DIRECTOR,
  permissions: [...DIRECTOR.permissions, 'GALLERY_READ', 'GALLERY_MANAGE'],
};

describe('Gallery of the school (US-06)', () => {
  let calls: ApiCall[];

  function open(
    photos: { items: unknown[]; total: number } = { items: [PHOTO], total: 1 },
    publish: () => Response = () => jsonReply(201, { galleryPhotoId: 'g-2' }),
  ) {
    calls = mockApi({
      '/years': () => jsonReply(200, { items: YEARS }),
      '/classes': () =>
        jsonReply(200, {
          items: [{ classId: 'c-1', schoolYearId: 'y-1', name: 'CP A', isActive: true }],
          total: 1,
        }),
      '/gallery/photos': (call) => (call.method === 'POST' ? publish() : jsonReply(200, photos)),
      '/gallery/photos/g-1/withdraw': () => jsonReply(204, null),
      '/app-info': () => jsonReply(200, { stage: 'test', version: '0', emulation: {} }),
    });
    render(<App />);
  }

  beforeEach(() => {
    useYearChoice.setState({ yearId: null });
    signedInAs(MANAGER);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the photos of the year and filters them by class', async () => {
    await router.navigate('/gallery');
    open();
    expect(await screen.findByRole('img', { name: 'Sortie au jardin' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox', { name: 'Afficher' }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'CP A' }));
    await waitFor(() =>
      expect(calls.filter((call) => call.path === '/gallery/photos').at(-1)?.query).toMatchObject({
        yearId: 'y-1',
        classId: 'c-1',
      }),
    );
  });

  it('hangs the prints month by month and opens one in large, with the keyboard to browse', async () => {
    await router.navigate('/gallery');
    open({
      items: [
        PHOTO,
        {
          ...PHOTO,
          galleryPhotoId: 'g-2',
          caption: 'Fête de fin de trimestre',
          takenOn: '2026-11-28',
        },
        {
          ...PHOTO,
          galleryPhotoId: 'g-3',
          caption: null,
          classId: null,
          className: null,
          takenOn: null,
          publishedAt: '2026-10-05T08:00:00.000Z',
        },
      ],
      total: 3,
    });
    // One section per month, in the order of the page, with the number of photos said once.
    expect(await screen.findByRole('region', { name: 'Novembre 2026' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Octobre 2026' })).getAllByRole('img'),
    ).toHaveLength(1);
    expect(screen.getByText('3 photos')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Agrandir la photo Sortie au jardin' }));
    const viewer = screen.getByRole('dialog', { name: 'Photo en grand : Sortie au jardin' });
    expect(within(viewer).getByRole('status')).toHaveTextContent('1 sur 3');
    expect(within(viewer).getByText('Publiée par Awa Demo')).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: 'Photo précédente' })).toBeDisabled();
    expect(within(viewer).getByRole('button', { name: 'Fermer' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(
      screen.getByRole('dialog', { name: 'Photo en grand : Fête de fin de trimestre' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Photo suivante' }));
    // A photo without a caption is named by where it was taken.
    const lastOne = screen.getByRole('dialog', { name: "Photo en grand : Photo : Toute l'école" });
    expect(within(lastOne).getByRole('status')).toHaveTextContent('3 sur 3');
    expect(within(lastOne).getByRole('button', { name: 'Photo suivante' })).toBeDisabled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('publishes several photos at once, and refuses a file that is too heavy', async () => {
    // jsdom draws no picture: the preview link is stood in for.
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: vi.fn() }),
    );
    await router.navigate('/gallery');
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Publier des photos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publier des photos' });
    const input = within(dialog).getByLabelText(/^Photos/);
    expect(input).toHaveAttribute('multiple');
    expect(input).toHaveAccessibleDescription(/10 Mo au plus par photo, 20 photos à la fois/);
    expect(within(dialog).getByText('Choisir des photos')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Publier' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Ce champ est obligatoire.');

    const heavy = new File(['x'], 'lourde.jpg', { type: 'image/jpeg' });
    Object.defineProperty(heavy, 'size', { value: 10 * 1024 * 1024 + 1 });
    const garden = new File([new Uint8Array(2048)], 'jardin.jpg', { type: 'image/jpeg' });
    const party = new File([new Uint8Array(1024)], 'fete.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [heavy, garden, party] } });
    // The heavy file is named and left out; the two others wait in the list.
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'lourde.jpg : Fichier trop volumineux',
    );
    const chosen = within(dialog).getByRole('list', { name: 'Photos' });
    expect(within(chosen).getAllByRole('listitem')).toHaveLength(2);
    expect(within(dialog).getByText(/2 photos choisies/)).toBeInTheDocument();
    expect(within(dialog).getByText('jardin.jpg')).toBeInTheDocument();
    expect(within(chosen).getByText(/^2 ko/)).toBeInTheDocument();

    // The same file chosen again is not listed twice, and one can be taken off.
    fireEvent.change(input, { target: { files: [garden] } });
    expect(within(chosen).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer fete.png' }));
    expect(within(chosen).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(input, { target: { files: [party] } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Publier les 2 photos' }));
    // One request per photo; the sheet closes once both are published.
    await waitFor(() =>
      expect(
        calls.filter((call) => call.method === 'POST' && call.path === '/gallery/photos'),
      ).toHaveLength(2),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps in the list the photos the server refused, to try again', async () => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: vi.fn() }),
    );
    await router.navigate('/gallery');
    let sent = 0;
    open(undefined, () => {
      sent += 1;
      return sent === 2
        ? jsonReply(422, { code: 'FILE_REJECTED' })
        : jsonReply(201, { galleryPhotoId: `g-${sent}` });
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Publier des photos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publier des photos' });
    const files = ['a.jpg', 'b.jpg', 'c.jpg'].map(
      (name, index) => new File([new Uint8Array(100 + index)], name, { type: 'image/jpeg' }),
    );
    fireEvent.change(within(dialog).getByLabelText(/^Photos/), { target: { files } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publier les 3 photos' }));

    expect(await within(dialog).findByText(/1 photo n'a pas pu être publiée/)).toBeInTheDocument();
    expect(sent).toBe(3);
    const chosen = within(dialog).getByRole('list', { name: 'Photos' });
    expect(within(chosen).getAllByRole('listitem')).toHaveLength(1);
    expect(within(chosen).getByText('b.jpg')).toBeInTheDocument();
    expect(within(chosen).getByText('Non publiée')).toBeInTheDocument();
  });

  it('withdraws a photo only with a reason', async () => {
    await router.navigate('/gallery');
    open();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Retirer la photo Sortie au jardin' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Retirer une photo' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer la photo' }));
    expect(calls.some((call) => call.path === '/gallery/photos/g-1/withdraw')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Motif'), {
      target: { value: 'Autorisation retiree' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer la photo' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/gallery/photos/g-1/withdraw')?.body).toEqual({
        reason: 'Autorisation retiree',
      }),
    );
  });

  it('keeps the gallery from the menu of an account without the right', async () => {
    signedInAs(DIRECTOR);
    await router.navigate('/');
    open();
    expect((await screen.findAllByRole('link', { name: 'Accueil' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Galerie' })).toBeNull();
  });
});
