/**
 * Star after the label of a field that must be filled (Gii, 30/11/2026). It is drawn by the
 * style sheet and hidden from screen readers: the field itself says it is required, and the
 * text of the label stays the bare name of the field.
 */
export function RequiredMark() {
  return <span aria-hidden className="ml-0.5 font-semibold text-danger after:content-['*']" />;
}
