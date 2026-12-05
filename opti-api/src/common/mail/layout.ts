/**
 * One layout for every transactional e-mail (decision of 05/12/2026): an HTML version in the
 * colours of the "encre" theme, and a plain text version built from the same content. E-mail
 * clients know neither oklch nor style sheets: the colours are the hex values of the theme, and
 * every style is inline. Every value is escaped, since a school name or a first name is typed by
 * a person.
 */

export interface MailContent {
  /** Short text the inbox shows next to the subject. */
  preview: string;
  title: string;
  /** Name of the school the message is about; absent for the platform (Atlas). */
  schoolName?: string;
  /** "Bonjour Awa," */
  greeting?: string;
  paragraphs: string[];
  /** One-time code, shown large and spaced (929 244). */
  code?: string;
  action?: { label: string; url: string };
  /** Small text under the button or the code, such as how long it lasts. */
  note?: string;
  /** Facts in a box: the code of the school, the address of its sign-in. */
  details?: { label: string; value: string; url?: string }[];
  /** Why the person receives the message, in grey at the bottom. */
  footer?: string;
}

export interface RenderedMail {
  text: string;
  html: string;
}

// Hex values of the light "encre" theme (opti-web/src/theme/themes/encre.css).
const COLOR = {
  page: '#fcf8ef',
  card: '#fffdfa',
  box: '#f6f1e5',
  ink: '#182233',
  muted: '#4f5869',
  border: '#e2dccf',
  link: '#3e66b3',
  pastel: '#c3d8fe',
  pastelInk: '#162644',
  soft: '#e6efff',
};
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace";

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Only an http(s) address becomes a link; anything else would be a way in for a script. */
function safeUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) throw new Error('Mail link must be an http(s) address');
  return escapeHtml(url);
}

/** "929244" reads "929 244": groups of three digits. */
export const spacedCode = (code: string): string => code.replace(/(\d{3})(?=\d)/g, '$1 ');

function htmlOf(content: MailContent): string {
  const paragraph = (text: string): string =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${COLOR.ink};">${escapeHtml(text)}</p>`;
  const school = content.schoolName
    ? `<p style="margin:0 0 6px;font-size:13px;font-weight:600;letter-spacing:0.4px;text-transform:uppercase;color:${COLOR.muted};">${escapeHtml(content.schoolName)}</p>`
    : '';
  const code = content.code
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;width:100%;"><tr><td align="center" style="background:${COLOR.soft};border:1.5px solid ${COLOR.pastelInk};border-radius:14px;padding:20px 12px;">
<span style="font-family:${MONO};font-size:36px;line-height:40px;font-weight:700;letter-spacing:6px;color:${COLOR.pastelInk};">${escapeHtml(spacedCode(content.code))}</span>
</td></tr></table>`
    : '';
  const action = content.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;"><tr><td style="border-radius:12px;background:${COLOR.pastel};border:1.5px solid ${COLOR.ink};box-shadow:3px 3px 0 ${COLOR.ink};">
<a href="${safeUrl(content.action.url)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:16px;font-weight:700;color:${COLOR.pastelInk};text-decoration:none;">${escapeHtml(content.action.label)}</a>
</td></tr></table>`
    : '';
  const note = content.note
    ? `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:${COLOR.muted};">${escapeHtml(content.note)}</p>`
    : '';
  // The address of the button, unless the box of details already shows it as a link.
  const fallback =
    content.action && !content.details?.some((item) => item.url === content.action?.url)
      ? `<p style="margin:0 0 16px;font-size:13px;line-height:19px;color:${COLOR.muted};">Si le bouton ne s'ouvre pas, copiez ce lien dans votre navigateur :<br><a href="${safeUrl(content.action.url)}" style="color:${COLOR.link};word-break:break-all;">${escapeHtml(content.action.url)}</a></p>`
      : '';
  const details = content.details?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;width:100%;background:${COLOR.box};border:1px solid ${COLOR.border};border-radius:12px;">${content.details
        .map(
          (item) =>
            `<tr><td style="padding:10px 16px 0;font-size:13px;color:${COLOR.muted};">${escapeHtml(item.label)}</td></tr>
<tr><td style="padding:2px 16px 10px;font-size:15px;font-weight:600;color:${COLOR.ink};word-break:break-all;">${
              item.url
                ? `<a href="${safeUrl(item.url)}" style="color:${COLOR.link};">${escapeHtml(item.value)}</a>`
                : escapeHtml(item.value)
            }</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const footer = content.footer
    ? `<p style="margin:0 0 8px;font-size:13px;line-height:19px;color:${COLOR.muted};">${escapeHtml(content.footer)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(content.title)}</title>
</head>
<body style="margin:0;padding:0;background:${COLOR.page};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.page};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="padding:0 4px 16px;">
<span style="font-size:20px;font-weight:800;color:${COLOR.ink};">opti-school</span>
<span style="font-size:14px;font-style:italic;color:${COLOR.link};">&nbsp;le cahier de l'&eacute;cole</span>
</td></tr>
<tr><td style="background:${COLOR.card};border:1.5px solid ${COLOR.border};border-radius:18px;padding:32px 28px;font-family:${FONT};">
${school}
<h1 style="margin:0 0 20px;font-size:24px;line-height:30px;font-weight:800;color:${COLOR.ink};"><span style="background:${COLOR.pastel};padding:0 4px;">${escapeHtml(content.title)}</span></h1>
${content.greeting ? paragraph(content.greeting) : ''}
${content.paragraphs.map(paragraph).join('\n')}
${code}
${action}
${note}
${details}
${fallback}
</td></tr>
<tr><td style="padding:20px 4px 0;font-family:${FONT};">
${footer}
<p style="margin:0;font-size:12px;line-height:18px;color:${COLOR.muted};">opti-school, le cahier de l'&eacute;cole. Ce message part automatiquement : n'y r&eacute;pondez pas.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function textOf(content: MailContent): string {
  const blocks: string[] = [];
  if (content.schoolName) blocks.push(content.schoolName);
  blocks.push(content.title);
  if (content.greeting) blocks.push(content.greeting);
  blocks.push(...content.paragraphs);
  // Digits together in the text version: it is pasted as it is.
  if (content.code) blocks.push(`Code : ${content.code}`);
  if (content.action) blocks.push(`${content.action.label} : ${content.action.url}`);
  if (content.note) blocks.push(content.note);
  if (content.details?.length)
    blocks.push(content.details.map((item) => `${item.label} : ${item.value}`).join('\n'));
  if (content.footer) blocks.push(content.footer);
  blocks.push(
    "-- \nopti-school, le cahier de l'école. Ce message part automatiquement : n'y répondez pas.",
  );
  return blocks.join('\n\n');
}

export function renderMail(content: MailContent): RenderedMail {
  return { text: textOf(content), html: htmlOf(content) };
}
