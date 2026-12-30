import { cp, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { buildUserscript } from './build-userscript.mjs'

const requirePackage = createRequire(import.meta.url)
const transformers = pathToFileURL(requirePackage.resolve('@huggingface/transformers'))
const runtime = pathToFileURL(createRequire(transformers).resolve('onnxruntime-web'))
const browserLibrary = new URL('dist/vendor/', import.meta.url)
const site = new URL('dist/', import.meta.url)

await cp(new URL('public/', import.meta.url), site, { recursive: true })
await mkdir(browserLibrary, { recursive: true })
await Promise.all([
  buildUserscript(new URL('subline.user.js', site)),
  build({
    entryPoints: [fileURLToPath(new URL('public/browser-translation.js', import.meta.url))],
    outfile: fileURLToPath(new URL('browser-translation.js', site)),
    bundle: true,
    minify: true,
    legalComments: 'eof',
    format: 'esm',
    platform: 'browser',
    conditions: ['onnxruntime-web-use-extern-wasm'],
    alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' },
  }),
  copyFile(new URL('../LICENSE', transformers), new URL('transformers-LICENSE.txt', browserLibrary)),
  cp(new URL('notices/', import.meta.url), browserLibrary, { recursive: true }),
  ...['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((file) =>
    copyFile(new URL(file, runtime), new URL(file, browserLibrary))
  ),
])

const index = new URL('index.html', site)
const markup = await readFile(index, 'utf8')
await writeFile(index, markup.replace('<html lang="en">', '<html lang="en" data-translation="browser">'))
await writeFile(new URL('.nojekyll', site), '')
