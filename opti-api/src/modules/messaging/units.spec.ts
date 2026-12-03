import { describe, expect, it } from 'vitest';

import { assertBody, render, variablesOf } from './template-kinds.js';
import { countUnits, fromCents, toCents } from './units.js';

describe('countUnits', () => {
  it('counts one SMS up to 160 GSM characters, then segments of 153', () => {
    expect(countUnits('SMS', 'a'.repeat(160))).toBe(1);
    expect(countUnits('SMS', 'a'.repeat(161))).toBe(2);
    expect(countUnits('SMS', 'a'.repeat(307))).toBe(3);
  });

  it('keeps é and è in the GSM alphabet but switches to 70 characters for ê or ç', () => {
    expect(countUnits('SMS', 'é'.repeat(160))).toBe(1);
    expect(countUnits('SMS', `${'a'.repeat(70)}ê`)).toBe(2);
    expect(countUnits('SMS', 'ç'.repeat(70))).toBe(1);
  });

  it('counts an extension character twice and a WhatsApp message once', () => {
    expect(countUnits('SMS', '€'.repeat(80))).toBe(1);
    expect(countUnits('SMS', '€'.repeat(81))).toBe(2);
    expect(countUnits('WHATSAPP', 'a'.repeat(900))).toBe(1);
  });

  it('multiplies prices in hundredths', () => {
    expect(fromCents(toCents('0.10') * 3)).toBe(0.3);
    expect(toCents('250.00')).toBe(25000);
  });
});

describe('message templates (TP-19)', () => {
  it('refuses a variable the kind does not declare, and a lone brace', () => {
    expect(() => assertBody('ABSENCE_ALERT', 'Bonjour {{student_first_name}}')).not.toThrow();
    expect(() => assertBody('ABSENCE_ALERT', 'Reste {{amount_due}}')).toThrow(
      'Undeclared template variable',
    );
    expect(() => assertBody('ABSENCE_ALERT', 'Bonjour {student_first_name}')).toThrow(
      'Unbalanced braces',
    );
    expect(() => assertBody('ABSENCE_ALERT', '   ')).toThrow();
  });

  it('renders the values and reports a missing one', () => {
    expect(variablesOf('{{ a }} et {{b}} et {{a}}')).toEqual(['a', 'b']);
    expect(render('Bonjour {{ name }}', { name: 'Awa' })).toBe('Bonjour Awa');
    expect(render('Bonjour {{name}}', {})).toBeNull();
    expect(render('Bonjour {{name}}', { name: '  ' })).toBeNull();
  });
});
