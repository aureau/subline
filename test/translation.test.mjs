import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.DEEPL_API_KEY = 'test-key:fx'
delete process.env.DEEPL_PLAN
const { translate } = await import('../translation.mjs')

test('sends each cue and its own context to DeepL in original order', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api-free.deepl.com/v2/translate')
    assert.equal(options.headers.Authorization, 'DeepL-Auth-Key test-key:fx')
    const payload = JSON.parse(options.body)
    assert.equal(payload.source_lang, 'ES')
    assert.equal(payload.target_lang, 'EN-US')
    const [text] = payload.text
    assert.equal(payload.context, text === 'Adiós' ? 'Hola' : 'Adiós')
    return Response.json({ translations: [{ text: text === 'Adiós' ? 'Goodbye' : 'Hello' }] })
  })
  const values = await translate({
    provider: 'deepl', source: 'ES', target: 'EN-US',
    items: [{ text: 'Hola', context: 'Adiós' }, { text: 'Adiós', context: 'Hola' }],
  }, new AbortController().signal)
  assert.deepEqual(values, ['Hello', 'Goodbye'])
  assert.equal(fetch.mock.callCount(), 2)
})

test('rejects unsupported local language pairs before loading a model', async () => {
  await assert.rejects(translate({
    provider: 'local', source: 'FR', target: 'EN-US', items: [{ text: 'Bonjour' }],
  }, new AbortController().signal), /supports Spanish to English/)
})
