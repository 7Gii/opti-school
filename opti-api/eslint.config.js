import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist/**', 'node_modules/**', 'eslint.config.js'] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    languageOptions: {
      parserOptions: { project: ['./tsconfig.test.json'], tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': 'error',
      // A search_path is set in one place only (rules.md section 5): business code goes through
      // withPublic or withTenant, never through the raw connection helper.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/db/connection.js'],
              message: 'Use withPublic or withTenant: never set a search_path directly.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/db/**/*.ts', 'test/**/*.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // The command-line tools of src/db print their report on the console.
    files: ['src/db/*-cli.ts', 'src/db/seed.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['src/types/**/*.d.ts'],
    rules: { '@typescript-eslint/no-namespace': 'off' },
  },
);
