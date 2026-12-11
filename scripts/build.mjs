import { build } from 'esbuild'
import { copyFileSync } from 'node:fs'
await build({
  entryPoints: ['desktop/main.mjs'],
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  external: ['electron'],
  outfile: 'build/main.cjs',
})
copyFileSync('desktop/preload.cjs', 'build/preload.cjs')
