import { defineConfig } from 'drizzle-kit';

/** Generates SQL migrations from `src/schema.ts` into `drizzle/` (run `pnpm db:generate`). */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/schema.ts',
  out: './drizzle',
});
