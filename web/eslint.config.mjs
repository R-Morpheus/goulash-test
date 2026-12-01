import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['dist/', 'coverage/', 'test-results/', 'playwright-report/']),
  { files: ['**/*.{mjs,ts,tsx}'], extends: [js.configs.recommended] },
  { files: ['**/*.{ts,tsx}'], extends: [tseslint.configs.recommended] },
  { files: ['src/**/*.{ts,tsx}', 'unit/**/*.{ts,tsx}', 'tests/**/*.ts'], languageOptions: { globals: globals.browser } },
  { files: ['*.config.{mjs,ts}', 'tests/**/*.ts', 'unit/**/*.{ts,tsx}'], languageOptions: { globals: globals.node } },
  {
    files: ['src/**/*.{ts,tsx}', 'unit/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
]);
