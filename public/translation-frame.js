const youtube = new Set(['https://www.youtube.com', 'https://m.youtube.com', 'https://youtube.com'])
const batchSize = 2
const maxLines = 12000

function translate({ data, origin, source }) {
  if (window.parent === window || source !== window.parent || !youtube.has(origin) ||
    data?.type !== 'subline-translate-srt' || !Array.isArray(data.lines)) return

  const lines = data.lines
  const send = (message) => source.postMessage({ type: 'subline-srt-translation', ...message }, origin)
  if (!lines.length || lines.length > maxLines || lines.some((line) => typeof line !== 'string' || line.length > 1200)) {
    send({ error: 'Use up to 12,000 subtitle lines with 1,200 characters or fewer per line.' })
    return
  }

  window.removeEventListener('message', translate)
  const translations = []
  let worker
  try {
    worker = new Worker(new URL('./browser-translation.js', import.meta.url), { type: 'module' })
  } catch {
    send({ error: 'Safari could not start the browser translator.' })
    return
  }

  function fail(message) {
    worker.terminate()
    send({ error: message })
  }

  function next() {
    const batch = lines.slice(translations.length, translations.length + batchSize)
    worker.postMessage(batch.map((text) => ({ text })))
  }

  worker.addEventListener('error', () => fail('Safari could not run the browser translator.'))
  worker.addEventListener('message', ({ data: result }) => {
    if (result.error) {
      fail(result.error)
      return
    }
    translations.push(...result.translations)
    if (translations.length === lines.length) {
      worker.terminate()
      send({ translations })
      return
    }
    if (translations.length === batchSize || translations.length % 8 === 0) {
      send({ completed: translations.length })
    }
    next()
  })
  send({ completed: 0 })
  next()
}

window.addEventListener('message', translate)
