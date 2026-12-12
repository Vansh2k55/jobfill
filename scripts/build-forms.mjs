// Bundles the React test forms (simulated Workday and Greenhouse applications).
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
await build({
  entryPoints: {
    workday: join(root, 'test-forms/src/workday.tsx'),
    greenhouse: join(root, 'test-forms/src/greenhouse.tsx'),
  },
  outdir: join(root, 'test-forms/dist'),
  bundle: true,
  format: 'iife',
  jsx: 'automatic',
  target: 'chrome110',
  define: { 'process.env.NODE_ENV': '"development"' },
  logLevel: 'info',
});
