import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['dist/**', 'web-preview/**', 'node_modules/**', 'shots/**', 'design/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "CallExpression[callee.property.name='toLocaleString'][arguments.length=0]",
        message: "toLocaleString() follows the player's OS locale, so the same save renders different numbers per machine. Pass 'en-US', or use fmt() from src/management/format.ts.",
      }],
    },
  },
  { files: ['**/*.ts'], rules: { '@typescript-eslint/consistent-type-imports': 'error', '@typescript-eslint/no-explicit-any': 'error' } },
);
