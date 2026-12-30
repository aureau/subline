const translator = new URL('https://aureau.github.io/subline/translation-frame.html')

export function translateSpanishSrt(lines, signal, onProgress) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.title = 'Subline subtitle translator'
    frame.hidden = true
    frame.src = translator.href
    const handshake = setTimeout(() => {
      finish(new Error('Safari could not open the translator in this tab. Use the Subline web translator below.'))
    }, 15000)

    function finish(error, translations) {
      clearTimeout(handshake)
      signal.removeEventListener('abort', cancel)
      window.removeEventListener('message', receive)
      frame.remove()
      if (error) reject(error)
      else resolve(translations)
    }

    function cancel() {
      finish(signal.reason)
    }

    function receive({ source, origin, data }) {
      if (source !== frame.contentWindow || origin !== translator.origin || data?.type !== 'subline-srt-translation') return
      clearTimeout(handshake)
      if (typeof data.error === 'string') finish(new Error(data.error))
      else if (Array.isArray(data.translations) && data.translations.length === lines.length &&
        data.translations.every((line) => typeof line === 'string' && line.trim())) finish(null, data.translations)
      else if (Number.isInteger(data.completed)) onProgress(data.completed)
      else finish(new Error('The translator returned an incomplete track.'))
    }

    frame.addEventListener('load', () => {
      frame.contentWindow.postMessage({ type: 'subline-translate-srt', lines }, translator.origin)
    }, { once: true })
    window.addEventListener('message', receive)
    signal.addEventListener('abort', cancel, { once: true })
    document.body.append(frame)
  })
}
