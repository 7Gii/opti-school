import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist/**', 'node_modules/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': 'error',
      // Icons come from the single registry src/icons.ts (ui-ux.md).
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'lucide-react', message: 'Import icons from src/icons.ts.' }] },
      ],
    },
  },
  {
    files: ['src/icons.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
