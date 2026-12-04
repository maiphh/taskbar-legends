# Tests

`npm test` runs the fast Vitest suite. Long seeded simulation and cohort tests carry the `slow` tag and run separately with `npm run test:slow`. Use `npm run test:all` to run both groups together.

CI runs the fast suite in `verify` and the tagged simulations in `slow-sims`. Desktop build jobs use `npm run test`, so they run the fast suite before building.
