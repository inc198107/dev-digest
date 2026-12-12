import { defineConfig } from 'vitest/config';
import path from 'node:path';

/** The client copy of `@devdigest/shared`, read only by `test/eval-shared-parity.test.ts`. */
const CLIENT_SHARED = path.resolve(__dirname, '../client/src/vendor/shared');

export default defineConfig({
  plugins: [
    {
      name: 'client-shared-zod',
      enforce: 'pre',
      /**
       * Resolves `zod` imported by the client copy of the contracts from the server's own
       * `node_modules`: the server CI jobs install no client dependencies, and both copies then
       * share one `zod` instance.
       * @param source The import specifier.
       * @param importer The importing file, if any.
       * @returns The server's `zod`, or null to leave the import to the default resolution.
       */
      async resolveId(source, importer) {
        if (source !== 'zod' || !importer || !path.resolve(importer).startsWith(CLIENT_SHARED)) return null;
        return this.resolve(source, path.resolve(__dirname, 'vitest.config.ts'), { skipSelf: true });
      },
    },
  ],
  resolve: {
    alias: {
      '@devdigest/shared': path.resolve(__dirname, 'src/vendor/shared'),
      '@devdigest/reviewer-core': path.resolve(__dirname, '../reviewer-core/src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    // Testcontainers integration tests can be slow to spin up Postgres.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
