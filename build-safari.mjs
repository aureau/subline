import { copyFile, cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { buildUserscript } from './build-userscript.mjs'

const output = new URL('dist-safari/', import.meta.url)
await cp(new URL('safari/resources/', import.meta.url), output, { recursive: true })
await copyFile(new URL('public/favicon.png', import.meta.url), new URL('icon.png', output))
await build({
  entryPoints: [
    fileURLToPath(new URL('safari/content.js', import.meta.url)),
    fileURLToPath(new URL('safari/popup.js', import.meta.url)),
  ],
  outdir: fileURLToPath(output),
  bundle: true,
  format: 'iife',
  target: 'safari16',
})

await buildUserscript(new URL('dist-userscript/subline.user.js', import.meta.url))
