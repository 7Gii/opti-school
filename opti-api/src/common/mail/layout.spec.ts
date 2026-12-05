import { describe, expect, it } from 'vitest';

import { renderMail, spacedCode } from './layout.js';

const base = { preview: 'Preview', title: 'Title', paragraphs: ['Hello'] };

describe('mail layout (05/12/2026)', () => {
  it('groups a one-time code by three digits in the HTML and keeps it whole in the text', () => {
    expect(spacedCode('929244')).toBe('929 244');
    const mail = renderMail({ ...base, code: '929244' });
    expect(mail.html).toContain('929 244');
    expect(mail.text).toContain('Code : 929244');
  });

  it('escapes every typed value', () => {
    const mail = renderMail({
      ...base,
      schoolName: '<script>alert(1)</script>',
      greeting: 'Bonjour "Awa" & co,',
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('&quot;Awa&quot; &amp; co');
  });

  it('turns only an http(s) address into a link', () => {
    const url = 'https://opti-school.example/ecole/north';
    const mail = renderMail({ ...base, action: { label: 'Open', url } });
    expect(mail.html).toContain(`href="${url}"`);
    expect(mail.text).toContain(`Open : ${url}`);
    expect(() =>
      renderMail({ ...base, action: { label: 'Open', url: 'javascript:alert(1)' } }),
    ).toThrow();
  });
});
