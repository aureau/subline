import { cp, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const requirePackage = createRequire(import.meta.url)
const transformers = pathToFileURL(requirePackage.resolve('@huggingface/transformers'))
const runtime = pathToFileURL(createRequire(transformers).resolve('onnxruntime-web'))
const browserLibrary = new URL('dist/vendor/', import.meta.url)
const site = new URL('dist/', import.meta.url)

await cp(new URL('public/', import.meta.url), site, { recursive: true })
await mkdir(browserLibrary, { recursive: true })
await Promise.all([
  copyFile(new URL('transformers.web.min.js', transformers), new URL('transformers.js', browserLibrary)),
  ...['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((file) =>
    copyFile(new URL(file, runtime), new URL(file, browserLibrary))
  ),
])

const index = new URL('index.html', site)
const markup = await readFile(index, 'utf8')
await writeFile(index, markup.replace('<html lang="en">', '<html lang="en" data-translation="browser">'))
await writeFile(new URL('.nojekyll', site), '')
