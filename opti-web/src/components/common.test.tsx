import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { arrangeMenu, NAV_ITEMS } from '../app/navigation';
import { safeText, toClipboardText, toCsv } from '../lib/export';
import { formatMoney } from '../lib/format';
import { ChoicePills } from './ChoicePills';
import { Modal } from './Modal';
import { MoneyAmount } from './MoneyAmount';
import { SearchableSelect } from './SearchableSelect';
import { TextField } from './TextField';

const OPTIONS = [
  { value: 'p', label: 'Primaire' },
  { value: 'c', label: 'Collège', hint: 'De la 7e à la 10e' },
  { value: 'l', label: 'Lycée' },
];

function Picker({ onChange }: { onChange: (value: string | null) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <SearchableSelect
      label="Section"
      clearLabel="Toutes"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('SearchableSelect', () => {
  it('narrows the list without the accents, and chooses with the keyboard', () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);
    const input = screen.getByRole('combobox', { name: 'Section' });
    // The focus alone, as a sheet gives it to its first field, leaves the list closed.
    fireEvent.focus(input);
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    fireEvent.click(input);
    expect(screen.getAllByRole('option')).toHaveLength(4);

    fireEvent.change(input, { target: { value: 'colle' } });
    // The first choice clears the value; the search keeps the one match after it.
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Toutes',
      'CollègeDe la 7e à la 10e',
    ]);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    expect(input).toHaveValue('Collège');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('says when nothing matches and closes on Escape', () => {
    render(<SearchableSelect label="Section" options={OPTIONS} value="p" onChange={vi.fn()} />);
    const input = screen.getByRole('combobox', { name: 'Section' });
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText('Aucun résultat')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('Primaire');
  });
});

describe('Modal', () => {
  it('is a titled dialog that takes the focus and closes on Escape or the cross', () => {
    const onClose = vi.fn();
    render(
      <Modal title="Nouvelle classe" onClose={onClose}>
        <input aria-label="Nom" />
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Nouvelle classe' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByLabelText('Nom')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('MoneyAmount', () => {
  it('groups the thousands and writes the currency code after the amount', () => {
    render(<MoneyAmount amount="1500000.00" currencyCode="GNF" />);
    expect(screen.getByText(/^1\s500\s000\sGNF$/)).toBeInTheDocument();
    expect(formatMoney(1234.5, 'EUR', 'fr')).toMatch(/^1\s234,50\sEUR$/);
    expect(formatMoney(1234.5, 'EUR', 'en')).toMatch(/^1,234\.50\sEUR$/);
  });
});

describe('exports', () => {
  const sheet = {
    title: 'Classes 2026-2027',
    headers: ['Classe', 'Capacité'],
    rows: [
      ['7e A; "bis"', 40],
      ['=HYPERLINK("http://example.org")', null],
    ],
    locale: 'fr',
  };

  it('writes a CSV the spreadsheets of the locale open, and never a formula', () => {
    expect(toCsv(sheet)).toBe(
      'Classe;Capacité\r\n"7e A; ""bis""";40\r\n"\'=HYPERLINK(""http://example.org"")";',
    );
    expect(toCsv({ ...sheet, locale: 'en' }).split('\r\n')[0]).toBe('Classe,Capacité');
    expect(safeText('+33 6')).toBe("'+33 6");
    expect(safeText(-5)).toBe(-5);
  });

  it('copies tab-separated lines', () => {
    expect(toClipboardText(sheet).split('\n')[1]).toBe('7e A; "bis"\t40');
  });
});

describe('required fields', () => {
  it('marks a required field with a star, without changing the name of the field', () => {
    render(
      <>
        <TextField label="Nom" required defaultValue="" />
        <TextField label="Quartier" defaultValue="" />
        <SearchableSelect
          label="Classe"
          required
          options={OPTIONS}
          value={null}
          onChange={vi.fn()}
        />
        <ChoicePills
          label="Genre"
          required
          options={[{ value: 'F', label: 'Fille' }]}
          value={null}
          onChange={vi.fn()}
        />
      </>,
    );
    // The star is drawn by the style sheet: the label keeps its bare text for every reader.
    const name = screen.getByLabelText('Nom');
    expect(name).toBeRequired();
    expect(name.closest('div')?.querySelector('label > span[aria-hidden]')).not.toBeNull();
    const optional = screen.getByLabelText('Quartier');
    expect(optional).not.toBeRequired();
    expect(optional.closest('div')?.querySelector('label > span[aria-hidden]')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Classe' })).toBeRequired();
    expect(screen.getByRole('radiogroup', { name: 'Genre' })).toBeRequired();
  });
});

describe('page behind a dialog', () => {
  it('does not scroll while a dialog is open, and is given back when the last one closes', () => {
    const root = document.documentElement;
    expect(root.style.overflow).toBe('');
    const first = render(
      <Modal title="Fiche" onClose={vi.fn()}>
        Contenu
      </Modal>,
    );
    expect(root.style.overflow).toBe('hidden');
    // A confirmation opened over the sheet, then closed: the sheet still holds the page.
    const second = render(
      <Modal title="Confirmer" onClose={vi.fn()}>
        Question
      </Modal>,
    );
    second.unmount();
    expect(root.style.overflow).toBe('hidden');
    first.unmount();
    expect(root.style.overflow).toBe('');
  });
});

describe('arrangeMenu', () => {
  it('puts the chosen paths first, keeps the order of the application for the rest, and drops what the account may not open', () => {
    const allowed = ['CLASS_READ', 'STUDENT_READ', 'FEE_READ'];
    const menu = arrangeMenu(NAV_ITEMS, ['/fees', '/unknown', '/'], (permission) =>
      allowed.includes(permission),
    );
    expect(menu.map((item) => item.path)).toEqual(['/fees', '/', '/classes', '/students']);
  });

  it('keeps the classes from a driver and a non-teaching employee', () => {
    // What GET /me gives each of the two roles (permissions.ts of the API).
    for (const allowed of [['TRANSPORT_READ', 'CLOCK_SELF'], ['CLOCK_SELF']]) {
      const paths = arrangeMenu(NAV_ITEMS, [], (permission) => allowed.includes(permission)).map(
        (item) => item.path,
      );
      expect(paths).not.toContain('/classes');
      expect(paths).toContain('/clock');
    }
  });
});

describe('password fields', () => {
  it('shows what is typed with the eye, then hides it again (05/12/2026)', () => {
    render(
      <>
        <TextField label="Mot de passe" type="password" defaultValue="secret-123" />
        <TextField label="Nom" defaultValue="" />
      </>,
    );
    const field = screen.getByLabelText('Mot de passe');
    expect(field).toHaveAttribute('type', 'password');
    // Only the password has an eye.
    expect(screen.getAllByRole('button')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }));
    expect(field).toHaveAttribute('type', 'text');
    expect(field).toHaveValue('secret-123');
    fireEvent.click(screen.getByRole('button', { name: 'Masquer le mot de passe' }));
    expect(field).toHaveAttribute('type', 'password');
  });
});
