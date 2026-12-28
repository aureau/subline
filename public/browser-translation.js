import { env, pipeline } from '@huggingface/transformers'

const wasm = env.backends.onnx.wasm
wasm.numThreads = 1
wasm.wasmPaths = {
  mjs: new URL('./vendor/ort-wasm-simd-threaded.mjs', import.meta.url).href,
  wasm: new URL('./vendor/ort-wasm-simd-threaded.wasm', import.meta.url).href,
}

let translator

self.addEventListener('message', async ({ data: items }) => {
  try {
    translator ??= await pipeline('translation', 'Xenova/opus-mt-es-en', {
      revision: 'eadfd7c658a9d8929ac3b8e996b68a68e2c7d480',
      device: 'wasm',
      dtype: 'q8',
    })
    const result = await translator(items.map(({ text }) => text.replace(/\s+/g, ' ').trim()), {
      max_new_tokens: 256,
    })
    const translations = result.map((cue) => cue.translation_text)
    if (translations.length !== items.length || translations.some((text) => !text?.trim())) {
      throw new Error('The translator returned an incomplete batch.')
    }
    self.postMessage({ translations })
  } catch (error) {
    self.postMessage({ error: error.message })
  }
})
