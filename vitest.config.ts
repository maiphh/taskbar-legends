import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'worker/**'],
    testTimeout: 300_000,
    hookTimeout: 300_000,
    tags: [{ name: 'slow', description: 'Long deterministic simulations and seeded cohorts' }],
  },
});
