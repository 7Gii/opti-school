import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router';

import { applyAppearance, useAppearance } from '../stores/appearance.store';
import { router } from './router';

/** Keeps <html> in step with the store, and with the system preference in automatic mode. */
function useAppearanceSync(): void {
  const theme = useAppearance((state) => state.theme);
  const mode = useAppearance((state) => state.mode);
  const followsSchool = useAppearance((state) => state.followsSchool);
  useEffect(() => {
    applyAppearance(theme, mode, followsSchool);
    if (mode !== 'system') return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => applyAppearance(theme, mode, followsSchool);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme, mode, followsSchool]);
}

export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
  );
  useAppearanceSync();
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
