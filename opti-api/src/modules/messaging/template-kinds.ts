import { AppError } from '../../common/errors/app-error.js';

export interface TemplateKind {
  /** Variables a body of this kind may use; nothing else reaches a guardian (rules.md 14). */
  variables: readonly string[];
  /** Body used until the school writes its own. French: it is content shown to people. */
  defaultBody: string;
}

/**
 * Kinds of message a school sends. The school rewrites the body, never the list of variables:
 * a message carries only what its kind declares.
 */
export const TEMPLATE_KINDS = {
  PAYMENT_REMINDER: {
    variables: ['student_first_name', 'amount_due', 'due_date', 'school_name'],
    defaultBody:
      '{{school_name}} : rappel, {{amount_due}} restent à régler pour {{student_first_name}} avant le {{due_date}}.',
  },
  PAYMENT_OVERDUE: {
    variables: ['student_first_name', 'amount_due', 'due_date', 'school_name'],
    defaultBody:
      "{{school_name}} : l'échéance du {{due_date}} est dépassée, {{amount_due}} restent dus pour {{student_first_name}}.",
  },
  PAYMENT_BALANCE: {
    variables: ['student_first_name', 'amount_due', 'school_name'],
    defaultBody:
      '{{school_name}} : {{amount_due}} restent à régler pour la scolarité de {{student_first_name}}.',
  },
  ABSENCE_ALERT: {
    variables: ['student_first_name', 'absence_date', 'school_name'],
    defaultBody:
      "{{school_name}} : {{student_first_name}} a été noté absent le {{absence_date}}. Merci de contacter l'école.",
  },
  REPORT_CARD_READY: {
    variables: ['student_first_name', 'period_name', 'school_name'],
    defaultBody:
      '{{school_name}} : le bulletin de {{student_first_name}} pour {{period_name}} est disponible.',
  },
} as const satisfies Record<string, TemplateKind>;

export type TemplateCode = keyof typeof TEMPLATE_KINDS;
export const TEMPLATE_CODES = Object.keys(TEMPLATE_KINDS) as TemplateCode[];
export const isTemplateCode = (code: string): code is TemplateCode => code in TEMPLATE_KINDS;

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;
export const BODY_MAX_LENGTH = 1000;

/** Names between double braces in a body, as written. */
export function variablesOf(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((match) => match[1] ?? ''))];
}

/** Refuses a body that uses a variable its kind does not declare. */
export function assertBody(code: TemplateCode, body: string): void {
  const text = body.trim();
  if (text.length === 0 || text.length > BODY_MAX_LENGTH)
    throw new AppError('VALIDATION_FAILED', 400, 'Template body length out of bounds');
  const declared: readonly string[] = TEMPLATE_KINDS[code].variables;
  const unknown = variablesOf(text).filter((name) => !declared.includes(name));
  if (unknown.length > 0)
    throw new AppError('TEMPLATE_VARIABLE_UNKNOWN', 400, 'Undeclared template variable', {
      variables: unknown,
    });
  // A lone brace would reach the guardian as is: the body is refused rather than sent broken.
  if (/[{}]/.test(text.replace(PLACEHOLDER, '')))
    throw new AppError('TEMPLATE_SYNTAX_INVALID', 400, 'Unbalanced braces in the template');
}

/** Body with its values; null when a variable used by the body has no value. */
export function render(body: string, values: Record<string, string>): string | null {
  let missing = false;
  const text = body.replace(PLACEHOLDER, (_match, name: string) => {
    const value = values[name]?.trim();
    if (!value) missing = true;
    return value ?? '';
  });
  return missing ? null : text;
}
