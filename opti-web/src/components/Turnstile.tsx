import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

interface TurnstileApi {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<TurnstileApi> | null = null;

/** Loads the script of Cloudflare once for the whole app, only on the page that needs it. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error('Turnstile not available'));
    };
    script.onerror = () => {
      loading = null;
      reject(new Error('Turnstile script not loaded'));
    };
    document.head.append(script);
  });
  return loading;
}

interface TurnstileProps {
  siteKey: string;
  /** Checked by the API: a token made for another form is refused. */
  action: string;
  /** A new value draws a fresh widget: a token serves only once. */
  generation: number;
  /** The token to send with the form, or null when it expired or the check failed. */
  onToken: (token: string | null) => void;
  /** The widget could not load or work: the form says so. */
  onUnavailable: () => void;
}

/**
 * Cloudflare Turnstile anti-robot check of a public form (decision of 05/12/2026). The widget
 * follows the language of the app and its light or dark mode.
 */
export function Turnstile({ siteKey, action, generation, onToken, onUnavailable }: TurnstileProps) {
  const { i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onToken, onUnavailable });
  useEffect(() => {
    handlers.current = { onToken, onUnavailable };
  }, [onToken, onUnavailable]);

  useEffect(() => {
    let widgetId: string | null = null;
    let isCancelled = false;
    void loadTurnstile()
      .then((api) => {
        if (isCancelled || !box.current) return;
        widgetId = api.render(box.current, {
          sitekey: siteKey,
          action,
          language: i18n.language,
          theme: document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light',
          callback: (token: string) => handlers.current.onToken(token),
          'expired-callback': () => handlers.current.onToken(null),
          'error-callback': () => {
            handlers.current.onToken(null);
            handlers.current.onUnavailable();
          },
        });
      })
      .catch(() => {
        if (!isCancelled) handlers.current.onUnavailable();
      });
    return () => {
      isCancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [siteKey, action, generation, i18n.language]);

  return <div ref={box} className="min-h-16" />;
}
