import { loadNativeCaptions } from './native-captions.js'

const extension = globalThis.browser ?? globalThis.chrome

extension.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type !== 'SUBLINE_FULLSCREEN_TRACK') return
  try {
    loadNativeCaptions(message.captions, message.offsetMs)
    reply({ ok: true })
  } catch (error) {
    reply({ ok: false, error: error.message })
  }
})
