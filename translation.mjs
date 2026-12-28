import { fileURLToPath } from 'node:url'

const apiKey = process.env.DEEPL_API_KEY?.trim()
const freePlan = process.env.DEEPL_PLAN ? process.env.DEEPL_PLAN === 'free' : apiKey?.endsWith(':fx')
const deepLEndpoint = freePlan ? 'https://api-free.deepl.com/v2/translate' : 'https://api.deepl.com/v2/translate'
let localModel

export const providers = { local: true, deepl: Boolean(apiKey) }

export class TranslationError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

function loadModel() {
  localModel ??= import('@huggingface/transformers').then(({ env, pipeline }) => {
    env.cacheDir = fileURLToPath(new URL('.cache/models/', import.meta.url))
    return pipeline('translation', 'onnx-community/opus-mt-es-en', {
      device: 'cpu',
      dtype: 'q8',
    })
  }).catch((error) => {
    localModel = undefined
    console.error('Local translation model failed to load:', error.message)
    throw new TranslationError('Could not load the Spanish translation model. Check the host computer’s internet access and try again.', 502)
  })
  return localModel
}

function validateRequest(body = {}) {
  const { provider, source, target, items } = body ?? {}
  if (!Object.hasOwn(providers, provider) || !providers[provider]) {
    throw new TranslationError('This translation provider is unavailable.')
  }
  if (typeof source !== 'string' || typeof target !== 'string' ||
      !/^(AUTO|[A-Z]{2,3})$/.test(source) || !/^[A-Z]{2,3}(?:-[A-Z]{2,4})?$/.test(target) ||
      source === target.split('-')[0]) {
    throw new TranslationError('Choose different source and target languages.')
  }
  if (provider === 'local' && (source !== 'ES' || target !== 'EN-US')) {
    throw new TranslationError('Local translation supports Spanish to English.')
  }
  const limit = provider === 'local' ? 12 : 4
  if (!Array.isArray(items) || !items.length || items.length > limit || items.some((item) =>
    typeof item?.text !== 'string' || !item.text.trim() || item.text.length > 1200 ||
    (item.context !== undefined && (typeof item.context !== 'string' || item.context.length > 2400))
  )) {
    throw new TranslationError('Subtitle lines must contain between 1 and 1,200 characters.')
  }
  return { provider, source, target, items }
}

async function translateDeepL({ text, context }, source, target, signal) {
  const params = { text: [text], target_lang: target, split_sentences: 'nonewlines' }
  if (source !== 'AUTO') params.source_lang = source
  if (context) params.context = context
  let response
  try {
    response = await fetch(deepLEndpoint, {
      method: 'POST',
      headers: { Authorization: `DeepL-Auth-Key ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal,
    })
  } catch {
    throw new TranslationError('DeepL could not be reached. Try again.', 502)
  }
  if (!response.ok) {
    const messages = {
      400: 'DeepL rejected this language pair or subtitle line.',
      403: 'DeepL rejected the configured API key. Check the key and API plan.',
      429: 'DeepL is receiving too many requests. Try again shortly.',
      456: 'The DeepL API quota has been reached.',
    }
    throw new TranslationError(messages[response.status] ?? 'DeepL could not translate this batch. Try again.', 502)
  }
  const data = await response.json()
  return data.translations?.[0]?.text
}

export async function translate(body, signal) {
  const { provider, source, target, items } = validateRequest(body)
  let values
  if (provider === 'local') {
    const model = await loadModel()
    signal.throwIfAborted()
    const output = await model(items.map(({ text }) => text.replace(/\s+/g, ' ').trim()), {
      max_new_tokens: 384,
      num_beams: 2,
    })
    values = output.map((item) => item.translation_text)
  } else {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(20000)])
    const requests = await Promise.allSettled(items.map((item) => translateDeepL(item, source, target, deadline)))
    const failed = requests.find((request) => request.status === 'rejected')
    if (failed) throw failed.reason
    values = requests.map((request) => request.value)
  }
  if (values.length !== items.length || values.some((value) => typeof value !== 'string' || !value.trim())) {
    throw new TranslationError('The translator returned an incomplete batch. Try again.', 502)
  }
  return values
}
