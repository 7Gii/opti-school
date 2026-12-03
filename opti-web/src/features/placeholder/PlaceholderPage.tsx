import { useTranslation } from 'react-i18next';

/** Screen of a module that a later lot delivers (delivery-plan.md). */
export function PlaceholderPage({ lot }: { lot: string }) {
  const { t } = useTranslation();
  return (
    <div className="card max-w-xl border-dashed p-6">
      <h1 className="text-2xl font-bold">
        <span className="highlight">{t('placeholder.title')}</span>
      </h1>
      <p className="mt-2 text-fg-muted">{t('placeholder.body', { lot })}</p>
    </div>
  );
}
