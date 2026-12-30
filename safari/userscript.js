import { readSubtitleFields, subtitleFileTypes } from './import-fields.js'
import { currentVideoId, loadNativeCaptions } from './native-captions.js'
import captionsCSS from './resources/captions.css'

function element(tag, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function subtitleField(id, title, required = false) {
  const label = element('label', title)
  const input = element('input')
  input.id = id
  input.type = 'file'
  input.accept = subtitleFileTypes
  input.required = required
  label.append(input)
  return label
}

function installControls() {
  const host = element('div')
  host.id = 'subline-userscripts'
  Object.assign(host.style, {
    position: 'fixed', right: 'max(14px, env(safe-area-inset-right))',
    bottom: 'max(18px, env(safe-area-inset-bottom))', zIndex: '2147483000',
  })
  const shadow = host.attachShadow({ mode: 'closed' })
  const launch = element('button', 'Subline')
  launch.type = 'button'
  launch.setAttribute('aria-haspopup', 'dialog')
  Object.assign(launch.style, {
    minHeight: '44px', padding: '0 16px', border: '0', borderRadius: '20px',
    color: '#fff', background: '#883b2b', font: '600 15px system-ui',
  })
  const dialog = element('dialog')
  dialog.setAttribute('aria-labelledby', 'subline-title')
  const title = element('h2', 'Fullscreen subtitles')
  title.id = 'subline-title'
  const form = element('form')
  const offsetLabel = element('label', 'Timing shift (seconds)')
  const offset = element('input')
  offset.id = 'offset'
  offset.type = 'number'
  offset.inputMode = 'decimal'
  offset.step = '0.1'
  offset.value = '0'
  offsetLabel.append(offset)
  const load = element('button', 'Load subtitles')
  load.type = 'submit'
  const close = element('button', 'Close')
  close.type = 'button'
  const actions = element('div')
  actions.className = 'actions'
  actions.append(load, close)
  const status = element('p')
  status.setAttribute('role', 'status')
  form.append(subtitleField('original', 'Original subtitle file', true),
    subtitleField('translation', 'Translated file for dual subtitles (optional)'), offsetLabel, actions, status)
  dialog.append(title, form)
  const style = element('style', `
    dialog { box-sizing: border-box; width: min(92vw, 390px); max-height: 88dvh; overflow: auto;
      border: 1px solid #b4afab; border-radius: 16px; padding: 20px; color: #202022; background: #faf8f5;
      font: 16px system-ui; color-scheme: light; }
    dialog::backdrop { background: #17141bb0; }
    h2 { margin: 0 0 16px; font-size: 21px; }
    label { display: block; margin-top: 12px; }
    input { display: block; box-sizing: border-box; max-width: 100%; min-height: 44px; margin-top: 5px; font: inherit; }
    button { min-height: 44px; border: 1px solid #b4afab; border-radius: 9px; padding: 0 12px; font: 600 15px system-ui; }
    button[type=submit] { color: #fff; background: #883b2b; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    [role=status]:empty { display: none; }
  `)
  shadow.append(style, launch, dialog)
  document.body.append(host)
  document.head.append(element('style', captionsCSS))

  launch.addEventListener('click', () => {
    status.textContent = ''
    dialog.showModal()
  })
  close.addEventListener('click', () => dialog.close())
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const videoId = currentVideoId()
    load.disabled = true
    try {
      const { captions, offsetMs } = await readSubtitleFields(form)
      if (currentVideoId() !== videoId) throw new Error('The video changed. Reopen Subline to load these subtitles.')
      loadNativeCaptions(captions, offsetMs)
      launch.textContent = 'Subline · Ready'
      dialog.close()
    } catch (error) {
      status.textContent = error.message
    } finally {
      load.disabled = false
    }
  })

  let lastVideoId
  function updateForVideo() {
    const videoId = currentVideoId()
    if (videoId === lastVideoId) return
    lastVideoId = videoId
    launch.hidden = !videoId
    launch.textContent = 'Subline'
    if (dialog.open) dialog.close()
    form.reset()
  }
  updateForVideo()
  setInterval(updateForVideo, 500)
}

if (!document.getElementById('subline-userscripts')) installControls()
