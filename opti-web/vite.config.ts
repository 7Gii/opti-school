import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // The API URL is baked into the bundle: a production build without it would ship a
  // localhost URL, so fail at build time instead.
  if (mode === 'production' && !env.VITE_API_URL) {
    throw new Error('VITE_API_URL is required for a production build');
  }
  return {
    plugins: [react(), tailwindcss()],
    server: { port: 5320, strictPort: true },
    preview: { port: 5320, strictPort: true },
  };
});
