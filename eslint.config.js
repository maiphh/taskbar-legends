import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['dist/**', 'web-preview/**', 'node_modules/**', 'shots/**', 'design/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // Inline /* global */ and eslint-disable are ignored and fail lint: add a global to the scripts block below or fix the code.
  { linterOptions: { noInlineConfig: true } },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: Object.fromEntries(['CanvasRenderingContext2D', 'DOMException', 'Event', 'HTMLElement', 'Storage', 'URL', 'clearTimeout', 'console', 'document', 'fetch', 'getComputedStyle', 'innerWidth', 'localStorage', 'process', 'requestAnimationFrame', 'sessionStorage', 'setTimeout', 'window'].map(name => [name, 'readonly'])) },
  },
  { files: ['**/*.ts'], rules: { '@typescript-eslint/consistent-type-imports': 'error', '@typescript-eslint/no-explicit-any': 'error' } },
  // Corrupt-save fixtures mutate arbitrary nested JSON; `any` is the point of this one file.
  { files: ['tests/save-v2.test.ts'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
);
