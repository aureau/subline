import { addIcon } from './icons.js'
import { alignSubtitleTrack, fitSubtitleAlignment } from './alignment.js'
import { setupFullscreen } from './fullscreen.js'
import { localPlayer, parseYouTubeLink, youtubePlayer } from './player.js'
import { activeCues, contextFor, createTrack, formatClock, parseSubtitles, parseTranscript, toSrt, transcriptRows } from './subtitles.js'

const $ = (id) => document.getElementById(id)
const browserTranslation = document.documentElement.dataset.translation === 'browser'
const modes = [...document.querySelectorAll('[data-mode]')]
const emptyTrack = createTrack()
const state = {
  original: null, translation: null, mode: 'dual', timeMs: 0, offsetMs: 0,
  player: null, video: null, videoVersion: 0, job: null, alignment: null,
}
const imports = { original: 0, translation: 0 }
const rowByCue = new Map()
let activeRows = new Set()
let previousOriginal = []
let previousTranslation = []
let playbackOriginal = emptyTrack
let playbackTranslation = emptyTrack
let demoTracks
let worker

for (const element of document.querySelectorAll('[data-icon]')) addIcon(element, element.dataset.icon)
const fullscreen = setupFullscreen($('watch-player'), $('fullscreen'), () => state.player?.enterFullscreen?.())
if (browserTranslation) $('provider').querySelector('[value="deepl"]').remove()
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close())
}

function status(id, message, error = false) {
  const element = $(id)
  element.hidden = !message
  element.textContent = message
  element.classList.toggle('error', error)
}

function makeText(tag, className, value) {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = value
  element.dir = 'auto'
  return element
}

function sameCues(a, b) {
  return a.length === b.length && a.every((cue, index) => cue === b[index])
}

function renderCaption(view, cues, language, fallback) {
  const id = view === 'original' ? 'original' : 'translated'
  const text = $(`${id}-text`)
  $(`${id}-line`).hidden = !cues.length
  const badge = $(view === 'original' ? 'original-code' : 'target-code')
  badge.textContent = language?.split('-')[0] || fallback
  text.lang = language?.toLowerCase() ?? ''
  text.dir = 'auto'
  text.textContent = cues.map((cue) => cue.text).join('\n')
}

function refreshScene(ms, force = false) {
  state.timeMs = ms
  const time = ms - state.offsetMs
  const originals = state.mode === 'translation' ? [] : activeCues(playbackOriginal, time)
  const translations = state.mode === 'original' ? [] : activeCues(playbackTranslation, time)
  if (!force && sameCues(previousOriginal, originals) && sameCues(previousTranslation, translations)) return
  previousOriginal = originals
  previousTranslation = translations
  renderCaption('original', originals, state.original?.language, 'ORIG')
  renderCaption('translation', translations, state.translation?.language, 'TR')
  const empty = $('caption-empty')
  empty.hidden = Boolean(originals.length || translations.length)
  if (!empty.hidden) {
    const missing = state.mode === 'translation' ? !state.translation : !state.original && !state.translation
    if (missing) {
      const link = document.createElement('a')
      link.href = '#tracks'
      link.textContent = state.mode === 'translation' ? 'Add a translation' : 'Add subtitles'
      link.addEventListener('click', async (event) => {
        if (!document.documentElement.classList.contains('watch-fullscreen')) return
        event.preventDefault()
        await fullscreen.exit()
        $('tracks').scrollIntoView()
      })
      empty.replaceChildren(link)
    } else {
      empty.textContent = 'No subtitle at this moment.'
    }
  }

  const next = new Set([...originals, ...translations].map((cue) => rowByCue.get(cue)).filter(Boolean))
  for (const row of activeRows) {
    if (!next.has(row)) {
      row.classList.remove('active')
      row.removeAttribute('aria-current')
    }
  }
  const list = $('transcript')
  const wasActive = [...next].some((row) => activeRows.has(row))
  for (const row of next) {
    row.classList.add('active')
    row.setAttribute('aria-current', 'true')
  }
  if (!wasActive && next.size) {
    const row = next.values().next().value
    const listRect = list.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    if (rowRect.top < listRect.top || rowRect.bottom > listRect.bottom) {
      list.scrollTop += rowRect.top - listRect.top - 10
    }
  }
  activeRows = next
}

function renderTranscript() {
  const list = $('transcript')
  const scroll = list.scrollTop
  const focusedTime = list.contains(document.activeElement) ? document.activeElement.dataset.time : undefined
  const rows = transcriptRows(state.mode === 'translation' ? emptyTrack : playbackOriginal,
    state.mode === 'original' ? emptyTrack : playbackTranslation)
  const fragment = document.createDocumentFragment()
  rowByCue.clear()
  activeRows.clear()
  let focusReplacement
  for (const row of rows) {
    const button = document.createElement('button')
    button.className = 'cue-row'
    button.type = 'button'
    button.dataset.time = row.startMs
    if (focusedTime === button.dataset.time) focusReplacement ??= button
    const timestamp = formatClock(row.startMs)
    if (timestamp.length > 5) button.classList.add('has-hours')
    const time = makeText('time', '', timestamp)
    const lines = document.createElement('span')
    lines.className = 'cue-copy'
    if (row.source) {
      const source = makeText('span', 'cue-source', row.source.text)
      source.lang = state.original?.language?.toLowerCase() ?? ''
      lines.append(source)
      rowByCue.set(row.source, button)
    }
    for (const cue of row.translations) {
      const text = makeText('span', row.source ? 'cue-target' : 'cue-source', cue.text)
      text.lang = state.translation?.language?.toLowerCase() ?? ''
      lines.append(text)
      rowByCue.set(cue, button)
    }
    button.append(time, lines)
    fragment.append(button)
  }
  if (!rows.length) {
    fragment.append(makeText('p', 'transcript-empty', state.mode === 'translation' ? 'Add a translation to read it here.' : 'Import a subtitle track to see its transcript.'))
  }
  list.replaceChildren(fragment)
  list.scrollTop = scroll
  focusReplacement?.focus({ preventScroll: true })
  $('line-count').textContent = `${rows.length} ${rows.length === 1 ? 'line' : 'lines'}`
}

function renderJobActions() {
  const running = Boolean(state.job?.controller)
  $('translate').disabled = running || !state.original
  $('cancel').hidden = !running
  $('download').hidden = !state.translation?.track.cues.length || Boolean(state.translation.partial)
}

function renderTiming() {
  const offset = state.offsetMs / 1000
  $('offset').textContent = `${offset > 0 ? '+' : ''}${offset.toFixed(1)} s`
  $('offset').disabled = !offset
  $('earlier').disabled = !(state.original || state.translation) || state.offsetMs <= -60000
  $('later').disabled = !(state.original || state.translation) || state.offsetMs >= 60000
}

function syncPlayerSubtitles() {
  const tracks = []
  if (state.original && state.mode !== 'translation') tracks.push(playbackOriginal)
  if (state.translation && state.mode !== 'original') tracks.push(playbackTranslation)
  state.player?.setSubtitles?.(tracks, state.offsetMs)
}

function render() {
  playbackOriginal = state.alignment?.original ?? state.original?.track ?? emptyTrack
  playbackTranslation = state.translation?.track ?? emptyTrack
  if (state.alignment && state.translation?.kind === 'generated') {
    playbackTranslation = alignSubtitleTrack(playbackTranslation, state.alignment.clock)
  }
  for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode))
  $('original-name').textContent = state.original?.name ?? 'No original track loaded'
  $('translation-name').textContent = state.translation?.name ?? 'No translation loaded'
  $('sync-subtitles').hidden = state.video?.kind !== 'youtube' || state.original?.kind !== 'file'
  $('sync-subtitles').textContent = state.alignment ? 'Adjust sync' : 'Sync to YouTube'
  $('reset-sync').hidden = !state.alignment
  renderTiming()
  renderJobActions()
  renderTranscript()
  refreshScene(state.timeMs, true)
  syncPlayerSubtitles()
}

function abandonJob() {
  state.job?.controller?.abort()
  state.job = null
}

function setTrack(kind, track) {
  abandonJob()
  if (kind === 'original') {
    state.original = track
    state.alignment = null
    if (state.translation?.kind !== 'file') state.translation = null
    state.offsetMs = 0
    state.mode = state.translation ? 'dual' : 'original'
  } else {
    state.translation = track
    state.mode = state.original ? 'dual' : 'translation'
  }
  status('track-status', '')
  render()
}

async function importFile(kind, file) {
  const version = state.videoVersion
  const ticket = ++imports[kind]
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('Choose a subtitle file smaller than 2 MB.')
    const track = parseSubtitles(await file.text())
    if (state.videoVersion === version && ticket === imports[kind]) setTrack(kind, { track, name: file.name, kind: 'file' })
  } catch (error) {
    if (state.videoVersion === version && ticket === imports[kind]) status('track-status', error.message, true)
  }
}

function openVideo(video) {
  state.videoVersion++
  const version = state.videoVersion
  state.player?.destroy()
  state.player = null
  state.video = video
  state.alignment = null
  fullscreen.setSource(video.kind)
  $('youtube-fullscreen-note').hidden = video.kind !== 'youtube'
  state.timeMs = (video.start ?? 0) * 1000
  $('video-title').textContent = video.title
  $('video-title').title = video.title
  $('video-kind').textContent = video.label
  status('playback-status', '')
  status('track-status', '')
  $('transcript').scrollTop = 0
  const callbacks = [
    (ms) => { if (version === state.videoVersion) refreshScene(ms) },
    (message) => { if (version === state.videoVersion) status('playback-status', message, Boolean(message)) },
  ]
  state.player = video.kind === 'youtube' ? youtubePlayer($('media'), video, ...callbacks)
    : localPlayer($('media'), video, ...callbacks)
  render()
}

function openUserVideo(video) {
  abandonJob()
  if (state.video?.kind === 'demo') {
    const originalWasDemo = state.original?.kind === 'demo'
    if (originalWasDemo) state.original = null
    if (state.translation?.kind === 'demo' || (originalWasDemo && state.translation?.kind === 'generated')) {
      state.translation = null
    }
  } else if (state.video) {
    state.original = null
    state.translation = null
  }
  state.offsetMs = 0
  state.mode = state.translation ? state.original ? 'dual' : 'translation' : 'original'
  openVideo(video)
}

async function loadDemo() {
  abandonJob()
  state.original = null
  state.translation = null
  state.mode = 'dual'
  state.offsetMs = 0
  openVideo({
    kind: 'demo', title: 'A walk through Valparaíso', label: 'Spanish demo',
    src: './demo/valparaiso.mp4', poster: './demo/poster.jpg',
  })
  const version = state.videoVersion
  try {
    demoTracks ??= Promise.all(['original', 'translation'].map(async (track) => {
      const response = await fetch(`./demo/${track}.srt`)
      if (!response.ok) throw new Error('The demo subtitle files could not be loaded.')
      return parseSubtitles(await response.text())
    })).catch((error) => {
      demoTracks = undefined
      throw error
    })
    const [original, translation] = await demoTracks
    if (version !== state.videoVersion) return
    if (!state.original) state.original = { track: original, language: 'ES', name: 'Spanish demo', kind: 'demo' }
    if (!state.translation && state.original.kind === 'demo') {
      state.translation = { track: translation, language: 'EN', name: 'English demo', kind: 'demo' }
    }
    render()
  } catch (error) {
    if (version === state.videoVersion) status('track-status', error.message, true)
  }
}

function adjustOffset(amount) {
  state.offsetMs = amount === 0 ? 0 : Math.min(60000, Math.max(-60000, state.offsetMs + amount))
  renderTiming()
  refreshScene(state.timeMs, true)
  syncPlayerSubtitles()
}

const sources = {
  AUTO: 'Detect language', ES: 'Spanish', EN: 'English', FR: 'French', DE: 'German', IT: 'Italian',
  PT: 'Portuguese', NL: 'Dutch', PL: 'Polish', AR: 'Arabic', JA: 'Japanese', KO: 'Korean', ZH: 'Chinese', UK: 'Ukrainian',
}
const targets = {
  'EN-US': 'English (US)', 'EN-GB': 'English (UK)', ES: 'Spanish', FR: 'French', DE: 'German', IT: 'Italian',
  'PT-BR': 'Portuguese (Brazil)', 'PT-PT': 'Portuguese (Portugal)', NL: 'Dutch', PL: 'Polish',
  AR: 'Arabic', JA: 'Japanese', KO: 'Korean', 'ZH-HANS': 'Chinese (Simplified)', 'ZH-HANT': 'Chinese (Traditional)', UK: 'Ukrainian',
}

function updateProvider() {
  const deepL = $('provider').value === 'deepl'
  $('deepl-languages').hidden = !deepL
  $('provider-note').textContent = deepL
    ? 'DeepL receives each subtitle and its neighboring lines for context.'
    : browserTranslation
      ? 'Runs on this device. The first translation downloads about 120 MB of model files.'
      : 'Runs on the host computer. The first translation downloads the Spanish-to-English model.'
  $('translate-error').hidden = true
}

async function checkProviders() {
  try {
    const response = await fetch('./api/providers')
    if (!response.ok) return
    const { deepl } = await response.json()
    if (deepl) {
      const option = $('provider').querySelector('[value="deepl"]')
      option.disabled = false
      option.textContent = 'DeepL · With context'
    }
  } catch {
    // Local file playback and imported tracks still work without the service.
  }
}

function translateInBrowser(items, signal) {
  signal.throwIfAborted()
  worker ??= new Worker(new URL('./browser-translation.js', import.meta.url), { type: 'module' })
  const current = worker
  return new Promise((resolve, reject) => {
    function cleanup() {
      current.removeEventListener('message', onMessage)
      current.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
    }
    function onMessage({ data }) {
      cleanup()
      if (data.error) reject(new Error(`The browser translator could not finish. ${data.error}`))
      else resolve(data.translations)
    }
    function resetWorker() {
      cleanup()
      current.terminate()
      worker = undefined
    }
    function onError() {
      resetWorker()
      reject(new Error('The browser translator could not start. Reload the page and try again.'))
    }
    function onAbort() {
      resetWorker()
      reject(signal.reason)
    }
    current.addEventListener('message', onMessage)
    current.addEventListener('error', onError)
    signal.addEventListener('abort', onAbort, { once: true })
    current.postMessage(items)
  })
}

async function translateBatch(settings, items, signal) {
  if (browserTranslation) return translateInBrowser(items, signal)
  const reply = await fetch('./api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...settings, items }),
    signal,
  })
  const result = await reply.json()
  if (!reply.ok) throw new Error(result.error ?? 'Translation failed. Try again.')
  return result.translations
}

async function translateTrack(settings) {
  const { provider, source, target } = settings
  const original = state.original
  const cues = original.track.cues
  const previous = state.job
  const resuming = previous?.original === original && previous.provider === provider &&
    previous.source === source && previous.target === target && previous.completed.length < cues.length
  const completed = resuming ? previous.completed : []
  const controller = new AbortController()
  const job = { ...settings, original, completed, controller }
  const targetName = provider === 'local' ? 'English' : targets[target]
  state.job = job
  const batchSize = browserTranslation ? 2 : provider === 'local' ? 12 : 4
  renderJobActions()
  status('track-status', completed.length ? `Translated ${completed.length} of ${cues.length} lines…`
    : provider === 'local' ? 'Starting the local translator. On first use it downloads the model…' : 'Connecting to DeepL…')

  try {
    while (completed.length < cues.length) {
      const start = completed.length
      const batch = cues.slice(start, start + batchSize)
      const items = batch.map(({ text }, index) => ({
        text, ...(provider === 'deepl' && { context: contextFor(cues, start + index).slice(0, 2400) }),
      }))
      const translations = await translateBatch(settings, items, controller.signal)
      if (state.job !== job) return
      controller.signal.throwIfAborted()
      const firstBatch = completed.length === 0
      completed.push(...batch.map((cue, index) => ({ ...cue, text: translations[index], originIndex: start + index })))
      const partial = completed.length < cues.length
      state.translation = { track: createTrack(completed), language: provider === 'local' ? 'EN' : target, name: targetName, kind: 'generated', partial }
      if (source !== 'AUTO') state.original.language = source
      if (firstBatch) state.mode = 'dual'
      render()
      status('track-status', partial ? `Translated ${completed.length} of ${cues.length} lines…`
        : `Translated ${completed.length} ${completed.length === 1 ? 'line' : 'lines'} into ${targetName}.`)
    }
  } catch (error) {
    if (state.job === job) {
      const progress = completed.length ? ` ${completed.length} of ${cues.length} lines are ready. Restart with the same settings to continue.` : ''
      const canceled = controller.signal.aborted
      status('track-status', (canceled ? 'Translation stopped.' : (error.message || 'Translation failed.')) + progress, !canceled)
    }
  } finally {
    if (state.job === job) {
      job.controller = null
      renderJobActions()
    }
  }
}

for (const button of modes) button.addEventListener('click', () => {
  state.mode = button.dataset.mode
  render()
})
$('transcript').addEventListener('click', (event) => {
  const cue = event.target.closest('[data-time]')
  if (cue) state.player?.seek(Math.max(0, Number(cue.dataset.time) + state.offsetMs))
})
$('earlier').addEventListener('click', () => adjustOffset(-100))
$('later').addEventListener('click', () => adjustOffset(100))
$('offset').addEventListener('click', () => adjustOffset(0))

$('open-video').addEventListener('click', () => {
  status('video-form-error', '')
  $('video-dialog').showModal()
})
$('youtube-form').addEventListener('submit', (event) => {
  event.preventDefault()
  try {
    const video = parseYouTubeLink($('youtube-url').value)
    openUserVideo({ ...video, kind: 'youtube', title: 'YouTube video', label: video.id })
    $('video-dialog').close()
  } catch (error) {
    status('video-form-error', error.message, true)
  }
})
$('pick-video').addEventListener('click', () => $('local-video').click())
$('local-video').addEventListener('change', ({ target }) => {
  const [file] = target.files
  target.value = ''
  if (!file) return
  openUserVideo({ kind: 'local', title: file.name.replace(/\.[^.]+$/, ''), label: 'Local video', src: URL.createObjectURL(file) })
  $('video-dialog').close()
})
$('load-demo').addEventListener('click', () => {
  $('video-dialog').close()
  void loadDemo()
})

for (const kind of ['original', 'translation']) {
  $(`pick-${kind}`).addEventListener('click', () => $(`${kind}-file`).click())
  $(`${kind}-file`).addEventListener('change', ({ target }) => {
    const [file] = target.files
    target.value = ''
    if (file) void importFile(kind, file)
  })
}
$('paste-captions').addEventListener('click', () => {
  status('paste-error', '')
  $('paste-dialog').showModal()
})
$('paste-form').addEventListener('submit', (event) => {
  event.preventDefault()
  try {
    const track = parseTranscript($('paste-text').value)
    imports.original++
    setTrack('original', { track, name: 'Pasted transcript', kind: 'paste' })
    $('paste-text').value = ''
    $('paste-dialog').close()
  } catch (error) {
    status('paste-error', error.message, true)
  }
})

$('sync-subtitles').addEventListener('click', () => {
  status('sync-error', '')
  $('sync-dialog').showModal()
})
$('sync-form').addEventListener('submit', (event) => {
  event.preventDefault()
  if (!state.original) return
  try {
    const reference = parseTranscript($('sync-text').value)
    const clock = fitSubtitleAlignment(state.original.track, reference)
    if (!clock) throw new Error('Could not match enough lines. Copy another section of the same video in the subtitle file’s language, or use the timing buttons.')
    state.alignment = { clock, original: alignSubtitleTrack(state.original.track, clock) }
    state.offsetMs = 0
    $('sync-dialog').close()
    render()
    status('track-status', `Aligned the original subtitles using ${clock.matches} matching lines.`)
  } catch (error) {
    status('sync-error', error.message, true)
  }
})
$('sync-dialog').addEventListener('close', () => { $('sync-text').value = '' })
$('reset-sync').addEventListener('click', () => {
  state.alignment = null
  state.offsetMs = 0
  $('sync-dialog').close()
  render()
  status('track-status', 'Restored the imported subtitle timings.')
})

for (const [id, options] of [['source-language', sources], ['target-language', targets]]) {
  for (const [value, label] of Object.entries(options)) $(id).add(new Option(label, value))
}
$('provider').addEventListener('change', updateProvider)
$('translate').addEventListener('click', () => {
  updateProvider()
  $('translate-dialog').showModal()
})
$('translate-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const provider = $('provider').value
  const source = provider === 'local' ? 'ES' : $('source-language').value
  const target = provider === 'local' ? 'EN-US' : $('target-language').value
  if (!state.original) return
  if (source === target.split('-')[0]) {
    status('translate-error', 'Choose different source and target languages.', true)
    return
  }
  const tooLong = state.original.track.cues.findIndex((cue) => cue.text.length > 1200)
  if (tooLong >= 0) {
    status('translate-error', `Subtitle line ${tooLong + 1} is over 1,200 characters. Split that line and import the track again.`, true)
    return
  }
  $('translate-dialog').close()
  void translateTrack({ provider, source, target })
})
$('cancel').addEventListener('click', () => state.job?.controller?.abort())

$('download').addEventListener('click', () => {
  if (!state.translation || state.translation.partial) return
  const srt = toSrt(playbackTranslation, state.offsetMs)
  if (!srt) {
    status('track-status', 'The timing adjustment moves all translated lines before the video starts.', true)
    return
  }
  const file = new Blob([srt], { type: 'text/plain;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = `${state.video?.title || 'Subline'}.${state.translation.language?.toLowerCase() || 'translated'}.srt`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
})

if (!browserTranslation) void checkProviders()
void loadDemo()
