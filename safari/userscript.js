import { formatClock } from '../public/subtitles.js'
import { readSubtitleFields, subtitleFileTypes } from './import-fields.js'
import {
  adjustNativeOffset, currentCaptionSession, currentVideoId, currentVideoTimeMs, loadNativeCaptions, preloadSpanishCaptions,
  resetNativeSync, restoreNativeCaptions, resyncToPlayhead, resyncToTranscript, stopVideoEnglish,
  useGeneratedEnglish, useOpenEnglishTranscript,
  useTranslatedTranscript, useVideoEnglish,
} from './native-captions.js'
import { forgetCaptions, getSavedCaptions, saveCaptions, snapshotCaptions } from './saved-captions.js'
import { translateSpanishSrt } from './translate-srt.js'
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

function disclosure(title, ...contents) {
  const section = element('details')
  section.append(element('summary', title), ...contents)
  return section
}

function captionControls(status, dialog, launch) {
  let saved
  let pendingSave
  let storageEpoch = 0

  function act(handler) {
    return () => {
      try {
        status.textContent = handler() ?? ''
      } catch (error) {
        status.textContent = error.message
      }
    }
  }

  function button(title, handler) {
    const control = element('button', title)
    control.type = 'button'
    control.addEventListener('click', act(handler))
    return control
  }

  const savedStatus = element('p')
  savedStatus.setAttribute('role', 'status')
  const forget = button('Forget saved subtitles', () => { void forgetSaved() })
  forget.hidden = true

  function showSaved(message) {
    savedStatus.textContent = message
    forget.hidden = !saved
  }

  async function remember(entry, active) {
    const epoch = storageEpoch
    const request = { entry, active }
    pendingSave = request
    try {
      await saveCaptions(entry)
      if (epoch === storageEpoch && entry.videoId === currentVideoId()) {
        saved = request
        showSaved(entry.english
          ? 'Saved both tracks and their timing on this device.'
          : 'Saved Spanish subtitles and their timing on this device.')
      }
    } catch (error) {
      if (epoch === storageEpoch && pendingSave === request && entry.videoId === currentVideoId()) {
        showSaved(`Couldn’t save subtitles. ${error.message}`)
      }
    } finally {
      if (pendingSave === request) pendingSave = null
    }
  }

  function saveCurrent(active, includeOriginalOnly = false) {
    const entry = active && snapshotCaptions(active, includeOriginalOnly)
    if (!entry) return
    const previous = (pendingSave ?? saved)?.entry
    if (!entry.english && previous?.videoId === entry.videoId && previous.english) {
      showSaved('This video still has a saved bilingual copy.')
      return
    }
    void remember(entry, active)
  }

  function saveTiming() {
    const existing = pendingSave ?? saved
    const active = currentCaptionSession()
    if (!active || existing?.active !== active) return
    void remember({ ...existing.entry, offsetMs: active.offsetMs, alignment: active.alignment ?? null }, active)
  }

  async function restoreForVideo(videoId) {
    const epoch = ++storageEpoch
    saved = pendingSave = null
    showSaved('')
    if (!videoId) return
    try {
      const entry = await getSavedCaptions(videoId)
      if (!entry || epoch !== storageEpoch || videoId !== currentVideoId() || pendingSave || saved) return
      saved = { entry, active: null }
      if (!currentCaptionSession()) {
        saved.active = restoreNativeCaptions(entry)
        launch.textContent = 'Subline · Restored'
      }
      showSaved(saved.active ? 'Restored saved subtitles for this video.' : 'This video has saved subtitles.')
    } catch (error) {
      if (epoch === storageEpoch && videoId === currentVideoId() && !pendingSave) showSaved(error.message)
    }
  }

  async function forgetSaved() {
    const previous = saved
    if (!previous) return
    const videoId = previous.entry.videoId
    const epoch = ++storageEpoch
    saved = pendingSave = null
    showSaved('')
    try {
      await forgetCaptions(videoId)
      if (epoch === storageEpoch && videoId === currentVideoId() && !saved && !pendingSave) {
        showSaved('Removed the saved copy for this video.')
      }
    } catch (error) {
      if (epoch === storageEpoch && videoId === currentVideoId() && !saved && !pendingSave) {
        saved = previous
        showSaved(`Couldn’t remove saved subtitles. ${error.message}`)
      }
    }
  }

  const timing = element('div')
  const offsetLabel = element('label', 'Timing shift (seconds)')
  const offset = element('input')
  offset.id = 'offset'
  offset.type = 'number'
  offset.inputMode = 'decimal'
  offset.step = 'any'
  offset.defaultValue = '0'
  offsetLabel.append(offset)

  function setOffset(offsetMs) {
    const active = currentCaptionSession()
    try {
      if (!Number.isFinite(offsetMs)) throw new Error('Enter a timing shift in seconds.')
      if (active) {
        adjustNativeOffset(offsetMs)
        saveTiming()
      }
      offset.value = String(offsetMs / 1000)
    } catch (error) {
      offset.value = String((active?.offsetMs ?? 0) / 1000)
      throw error
    }
  }

  const enteredOffset = () => Math.round(Number(offset.value) * 1000)
  offset.addEventListener('change', act(() => setOffset(offset.validity.badInput ? NaN : enteredOffset())))
  const timingButtons = element('div')
  timingButtons.className = 'actions'
  timingButtons.append(
    button('0.1 s earlier', () => setOffset(enteredOffset() - 100)),
    button('0.1 s later', () => setOffset(enteredOffset() + 100)),
    button('Reset sync', () => {
      if (currentCaptionSession()) {
        resetNativeSync()
        saveTiming()
      }
      offset.value = '0'
      return 'Restored the subtitle file’s timing.'
    }),
  )
  timing.append(offsetLabel, timingButtons)

  const searchLabel = element('label', 'Find a subtitle line')
  const search = element('input')
  search.type = 'search'
  search.placeholder = 'Search the original subtitles'
  searchLabel.append(search)
  const lineLabel = element('label', 'Subtitle line')
  const lines = element('select')
  lines.id = 'subline-sync-line'
  lineLabel.htmlFor = lines.id
  const match = button('Match to current time', () => {
    offset.value = String(resyncToPlayhead(Number(lines.value)) / 1000)
    saveTiming()
    return 'Matched the line to the current video time.'
  })

  function populateLines() {
    const active = currentCaptionSession()
    if (!active) return
    const cues = active.original.cues
    const fileTime = (currentVideoTimeMs() - active.offsetMs - (active.alignment?.shiftMs ?? 0)) /
      (active.alignment?.rate ?? 1)
    const next = cues.findIndex((cue) => cue.startMs > fileTime)
    const nearby = next === -1 ? cues.length - 1 : Math.max(0, next - 1)
    const query = search.value.trim().toLowerCase()
    const start = query ? 0 : Math.max(0, nearby - 12)
    const end = query ? cues.length : Math.min(cues.length, start + 25)
    const options = []
    for (let i = start; i < end && options.length < 80; i++) {
      const text = cues[i].text.replace(/\s+/g, ' ')
      if (query && !text.toLowerCase().includes(query)) continue
      const option = element('option', `${formatClock(cues[i].startMs)} · ${text.slice(0, 100)}`)
      option.value = String(i)
      options.push(option)
    }
    lines.replaceChildren(...options)
    if (!query) lines.value = String(nearby)
    match.disabled = !options.length
    if (!options.length) lines.append(element('option', 'No matching lines'))
  }

  const referenceLabel = element('label', 'Timestamped transcript in the original language')
  const reference = element('textarea')
  reference.rows = 3
  referenceLabel.append(reference)
  const transcriptSync = disclosure('Sync from a transcript', referenceLabel, button('Sync transcript', () => {
    const matches = resyncToTranscript(reference.value)
    saveTiming()
    offset.value = '0'
    populateLines()
    return `Synced timing using ${matches} matching lines.`
  }))
  const resync = disclosure('Resync', element('p', 'Pause where the spoken line starts and choose the matching subtitle.'),
    searchLabel, lineLabel, lines, match, transcriptSync)
  resync.addEventListener('toggle', () => { if (resync.open) populateLines() })
  search.addEventListener('input', populateLines)

  const englishLabel = element('label', 'Timestamped English transcript')
  const english = element('textarea')
  english.rows = 3
  englishLabel.append(english)
  const englishStatus = element('p')
  englishStatus.setAttribute('role', 'status')
  let englishJob
  const englishStop = button('Clear added English', () => {
    englishJob?.abort()
    stopVideoEnglish()
    englishStatus.textContent = ''
    englishStop.hidden = true
    launch.textContent = 'Subline · Ready'
  })

  function showEnglishStatus(message) {
    englishStatus.textContent = message
    englishStop.hidden = false
  }

  const cancelEnglish = button('Cancel loading English', () => {
    englishJob?.abort()
    englishStatus.textContent = 'Stopped loading English.'
    cancelEnglish.hidden = true
    launch.textContent = 'Subline · Ready'
  })
  cancelEnglish.hidden = true

  async function runEnglishJob(label, task, closeDialog = false) {
    englishJob?.abort()
    const job = new AbortController()
    englishJob = job
    englishStatus.textContent = label
    cancelEnglish.hidden = false
    if (closeDialog) dialog.close()
    launch.textContent = 'Subline · Loading English'
    try {
      const count = await task(job.signal)
      job.signal.throwIfAborted()
      saveCurrent(currentCaptionSession())
      showEnglishStatus(`Loaded ${count} timed English lines. Turn off YouTube’s captions if they’re still visible.`)
      launch.textContent = 'Subline · English ready'
    } catch (error) {
      if (job.signal.aborted) return
      englishStatus.textContent = error.message
      launch.textContent = 'Subline · English options'
      if (closeDialog && !dialog.open) dialog.showModal()
    } finally {
      if (englishJob === job) {
        englishJob = null
        cancelEnglish.hidden = true
      }
    }
  }

  function loadTranscript(automatic) {
    return runEnglishJob('Loading timed English…', (signal) => useOpenEnglishTranscript(signal, automatic), automatic)
  }

  function translateOriginal() {
    const original = currentCaptionSession()?.original
    if (!original) throw new Error('Load a Spanish subtitle file first.')
    return runEnglishJob('Starting Spanish-to-English translation. The model downloads on first use.', async (signal) => {
      const lines = original.cues.map(({ text }) => text)
      const translations = await translateSpanishSrt(lines, signal, (completed) => {
        if (completed) englishStatus.textContent = `Translated ${completed} of ${lines.length} lines. Keep this tab open.`
      })
      signal.throwIfAborted()
      useGeneratedEnglish(original, translations)
      return translations.length
    })
  }

  const pasteEnglish = disclosure('Paste English transcript', englishLabel, button('Use English transcript', () => {
    englishJob?.abort()
    useTranslatedTranscript(english.value)
    saveCurrent(currentCaptionSession())
    showEnglishStatus('English transcript added. Turn off YouTube’s captions if they’re still visible.')
    launch.textContent = 'Subline · English ready'
  }))
  const translateLink = element('a', 'Translate your Spanish SRT in Subline')
  translateLink.href = 'https://aureau.github.io/subline/'
  translateLink.target = '_blank'
  translateLink.rel = 'noopener noreferrer'
  const englishActions = element('div')
  englishActions.className = 'actions'
  englishActions.append(button('Preload YouTube English', () => { void loadTranscript(true) }),
    button('Translate Spanish SRT', () => { void translateOriginal() }))
  const dual = disclosure('Add an English line', englishActions, englishStatus, cancelEnglish, englishStop,
    disclosure('Use a displayed transcript', element('p', 'Open Show transcript in YouTube and select English there if available.'),
      button('Load displayed English', () => { void loadTranscript(false) }), pasteEnglish),
    disclosure('Mirror live captions', element('p', 'Select English in YouTube’s caption menu and keep captions on.'),
      button('Use YouTube English', () => {
        englishJob?.abort()
        showEnglishStatus(useVideoEnglish(showEnglishStatus))
        launch.textContent = 'Subline · Ready'
      })), translateLink)

  return {
    timing, resync, dual, savedStatus, forget, restoreForVideo, saveCurrent,
    open() {
      const active = currentCaptionSession()
      resync.hidden = dual.hidden = !active
      englishStop.hidden = !active?.mirrorEnglish && !active?.videoTranslation && !active?.generatedEnglish
      if (active) offset.value = String(active.offsetMs / 1000)
      if (resync.open) populateLines()
    },
    reset() {
      englishJob?.abort()
      for (const section of [resync, dual, ...resync.querySelectorAll('details'), ...dual.querySelectorAll('details')]) {
        section.open = false
      }
      englishStatus.textContent = ''
    },
  }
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
  const header = element('header')
  const title = element('h2', 'Fullscreen subtitles')
  title.id = 'subline-title'
  const form = element('form')
  const load = element('button', 'Load subtitles')
  load.type = 'submit'
  const spanish = element('button', 'Load YouTube Spanish')
  spanish.type = 'button'
  const close = element('button', 'Close')
  close.type = 'button'
  header.append(title, close)
  const actions = element('div')
  actions.className = 'actions'
  actions.append(load, spanish)
  const status = element('p')
  status.setAttribute('role', 'status')
  const controls = captionControls(status, dialog, launch)
  form.append(controls.timing, controls.resync, controls.dual, controls.savedStatus, controls.forget, status,
    subtitleField('original', 'Original subtitle file', true),
    subtitleField('translation', 'Translated file for dual subtitles (optional)'), actions)
  dialog.append(header, form)
  const style = element('style', `
    dialog { box-sizing: border-box; width: min(92vw, 390px); max-height: 88dvh; overflow: auto;
      border: 1px solid #b4afab; border-radius: 16px; padding: 20px; color: #202022; background: #faf8f5;
      font: 16px system-ui; color-scheme: light; }
    dialog::backdrop { background: #17141bb0; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    h2 { margin: 0; font-size: 21px; }
    label { display: block; margin-top: 12px; }
    input, select, textarea { display: block; box-sizing: border-box; max-width: 100%; min-height: 44px; margin-top: 5px; font: inherit; }
    select, textarea, input[type=search] { width: 100%; }
    input[type=number] { width: 8em; }
    button { min-height: 44px; border: 1px solid #b4afab; border-radius: 9px; padding: 0 12px; font: 600 15px system-ui; }
    button[type=submit] { color: #fff; background: #883b2b; }
    details { margin-top: 7px; }
    details button { margin-top: 8px; }
    summary { box-sizing: border-box; min-height: 44px; padding: 10px 0; font-weight: 600; }
    details p { margin: 0; }
    details a { display: inline-block; margin-top: 6px; padding: 10px 0; color: #883b2b; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    details .actions { margin-top: 0; }
    details .actions button { margin-top: 0; }
    [role=status]:empty { display: none; }
    details [role=status]:not(:empty) { margin-top: 8px; }
  `)
  shadow.append(style, launch, dialog)
  document.body.append(host)
  document.head.append(element('style', captionsCSS))

  launch.addEventListener('click', () => {
    status.textContent = ''
    controls.open()
    dialog.showModal()
  })
  close.addEventListener('click', () => dialog.close())
  let spanishJob

  function cancelSpanishLoad() {
    spanishJob?.abort()
    spanishJob = null
    spanish.textContent = 'Load YouTube Spanish'
  }

  spanish.addEventListener('click', async () => {
    if (spanishJob) {
      cancelSpanishLoad()
      launch.textContent = currentCaptionSession() ? 'Subline · Ready' : 'Subline'
      status.textContent = 'Spanish subtitle loading stopped.'
      return
    }

    const videoId = currentVideoId()
    if (!videoId) return
    const job = new AbortController()
    spanishJob = job
    spanish.textContent = 'Cancel Spanish load'
    launch.textContent = 'Subline · Loading Spanish'
    dialog.close()
    try {
      const active = await preloadSpanishCaptions(videoId, job.signal)
      job.signal.throwIfAborted()
      controls.reset()
      controls.saveCurrent(active, true)
      launch.textContent = 'Subline · Spanish ready'
      if (dialog.open) dialog.close()
    } catch (error) {
      if (job.signal.aborted || videoId !== currentVideoId()) return
      launch.textContent = currentCaptionSession() ? 'Subline · Ready' : 'Subline'
      status.textContent = error.message
      if (!dialog.open) dialog.showModal()
    } finally {
      if (spanishJob === job) cancelSpanishLoad()
    }
  })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    cancelSpanishLoad()
    const videoId = currentVideoId()
    load.disabled = true
    try {
      const { captions, offsetMs } = await readSubtitleFields(form)
      if (currentVideoId() !== videoId) throw new Error('The video changed. Reopen Subline to load these subtitles.')
      controls.reset()
      const active = loadNativeCaptions(captions, offsetMs)
      if (active.translated) controls.saveCurrent(active)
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
    cancelSpanishLoad()
    launch.hidden = !videoId
    launch.textContent = 'Subline'
    if (dialog.open) dialog.close()
    form.reset()
    controls.reset()
    void controls.restoreForVideo(videoId)
  }
  updateForVideo()
  setInterval(updateForVideo, 500)
}

if (!document.getElementById('subline-userscripts')) installControls()
