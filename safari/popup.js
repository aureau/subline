const extension = globalThis.browser ?? globalThis.chrome
const form = document.querySelector('form')
const status = document.querySelector('#status')

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const button = form.querySelector('button')
  button.disabled = true
  status.textContent = 'Reading subtitles…'
  try {
    const [tab] = await extension.tabs.query({ active: true, currentWindow: true })
    if (tab?.id === undefined) throw new Error('Open a YouTube watch page in Safari first.')
    const files = ['#original', '#translation'].flatMap((selector) => [...form.querySelector(selector).files])
    if (files.some((file) => file.size > 2 * 1024 * 1024)) throw new Error('Use subtitle files smaller than 2 MB.')
    const captions = await Promise.all(files.map((file) => file.text()))
    let response
    try {
      response = await extension.tabs.sendMessage(tab.id, {
        type: 'SUBLINE_FULLSCREEN_TRACK',
        captions,
        offsetMs: Math.round(Number(form.querySelector('#offset').value) * 1000),
      })
    } catch {
      throw new Error('Open or reload the YouTube watch page and grant Subline access in Safari.')
    }
    if (!response?.ok) throw new Error(response?.error ?? 'Subline could not reach the YouTube player.')
    status.textContent = 'Play the video and tap YouTube’s fullscreen button. Select Subline subtitles if prompted.'
  } catch (error) {
    status.textContent = error.message
  } finally {
    button.disabled = false
  }
})
