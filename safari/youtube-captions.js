import { parseTranscript } from '../public/subtitles.js'

const captionLayer = '.ytp-caption-window-container, #ytp-caption-window-container'
const mirrored = 'data-subline-mirrored-captions'
const liveCueDurationMs = 8000
const transcriptRow = 'transcript-segment-view-model, ytd-transcript-segment-renderer'
const transcriptPanel = 'ytd-transcript-renderer, ytd-transcript-search-panel-renderer, [target-id*="transcript"], ytm-transcript-renderer'
const description = 'ytd-watch-metadata, ytm-slim-video-metadata-section-renderer, ytm-expandable-video-description-body-renderer, ytm-engagement-panel'
export const youtubeCaptionLanguages = {
  english: { name: 'English', label: /^English\b/i, code: /^en(?:-|$)/i },
  spanish: { name: 'Spanish', label: /^(?:Spanish|Español)\b/i, code: /^es(?:-|$)/i },
}

function captionText(layer) {
  if (!layer) return ''
  const style = getComputedStyle(layer)
  if (style.display === 'none' || style.visibility === 'hidden') return ''
  const lines = layer.querySelectorAll('.caption-visual-line')
  // YouTube's live line breaks reflect its own width and change as it adds words.
  const text = lines.length ? Array.from(lines, (line) => line.textContent).join(' ') : layer.innerText
  return text.replace(/\s+/g, ' ').trim()
}

export function mirrorYouTubeCaptions(video, onCaption) {
  const player = video.closest('.html5-video-player, #movie_player, #player-container-id, #player') ?? video.parentElement
  let previousLayer
  let previousText
  let endMs = 0

  function clear() {
    previousLayer?.removeAttribute(mirrored)
    onCaption(null)
  }

  function read() {
    if (video.seeking) return
    const layer = player.querySelector(captionLayer) ?? player.querySelector('.caption-window')
    const text = captionText(layer)
    if (layer === previousLayer && text === previousText) {
      if (layer?.hasAttribute(mirrored) && video.currentTime * 1000 >= endMs) clear()
      return
    }

    if (previousLayer !== layer) previousLayer?.removeAttribute(mirrored)
    previousLayer = layer
    previousText = text
    if (!text) {
      clear()
      return
    }
    const startMs = Math.floor(video.currentTime * 1000)
    endMs = startMs + liveCueDurationMs
    layer.toggleAttribute(mirrored, onCaption({ text, startMs, endMs }))
  }

  const observer = new MutationObserver(read)
  observer.observe(player, {
    childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: ['hidden', 'style'],
  })
  video.addEventListener('timeupdate', read)
  video.addEventListener('seeking', clear)
  video.addEventListener('seeked', read)
  read()

  return () => {
    observer.disconnect()
    video.removeEventListener('timeupdate', read)
    video.removeEventListener('seeking', clear)
    video.removeEventListener('seeked', read)
    clear()
  }
}

function transcriptRows(root = document) {
  return Array.from(root.querySelectorAll(transcriptRow)).flatMap((row) => {
    const timestamp = row.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp')
    if (!timestamp?.getClientRects().length) return []
    const time = timestamp.textContent.trim()
    const text = row.querySelector('span[role="text"], .segment-text')?.textContent.replace(/\s+/g, ' ').trim()
    return /^\d{1,4}:\d{2}(?::\d{2})?$/.test(time) && text ? [{ row, line: `${time} ${text}` }] : []
  })
}

function label(control) {
  return (control.getAttribute('aria-label') ?? control.textContent).trim()
}

function findControl(root, selector, expected) {
  return Array.from(root.querySelectorAll(selector)).find((control) =>
    control.getClientRects().length && !control.disabled && expected.test(label(control)))
}

async function waitFor(read, signal, maxMs = 3000) {
  const deadline = performance.now() + maxMs
  do {
    signal?.throwIfAborted()
    const value = read()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  } while (performance.now() < deadline)
  signal?.throwIfAborted()
  return null
}

async function openTranscript(signal) {
  const findShow = () => findControl(document, 'button, [role="button"]', /^Show transcript$/i)
  let show = findShow()
  if (!show) {
    const metadata = document.querySelector(description)
    const more = metadata && Array.from(metadata.querySelectorAll('#expand, button, [role="button"]')).find((control) =>
      control.getClientRects().length && (/^(?:…|\.{2,3})?\s*more$/i.test(label(control)) ||
        /^\s*(?:show|expand)\s+(?:video\s+)?description$/i.test(label(control))))
    if (more) {
      more.click()
      show = await waitFor(findShow, signal)
    }
  }
  if (!show) throw new Error('YouTube did not show a transcript button here. Try opening Show transcript in the video description.')
  show.click()
}

function hasTranscriptLanguage(panel, language) {
  const row = transcriptRows(panel)[0]?.row
  const code = panel.getAttribute('lang') ?? row?.getAttribute('lang') ?? row?.querySelector('[lang]')?.getAttribute('lang')
  if (language.code.test(code ?? '')) return true
  if (findControl(panel, 'button[aria-haspopup], [role="combobox"], yt-sort-filter-sub-menu-renderer button', language.label)) return true
  const selected = panel.querySelector('select option:checked, [role="option"][aria-selected="true"]')
  return Boolean(selected && (language.label.test(selected.textContent.trim()) || language.code.test(selected.value ?? '')))
}

async function selectTranscriptLanguage(panel, signal, language) {
  if (hasTranscriptLanguage(panel, language)) return true
  const sample = () => transcriptRows(panel).slice(0, 6).map(({ line }) => line).join('\n')
  const oldSample = sample()
  const waitForNewRows = () => waitFor(() => {
    const currentSample = sample()
    return currentSample && currentSample !== oldSample
  }, signal)
  const select = panel.querySelector('select')
  const option = select && Array.from(select.options).find((choice) =>
    !choice.disabled && (language.label.test(choice.textContent.trim()) || language.code.test(choice.value)))
  if (option && select.getClientRects().length) {
    select.value = option.value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    if (await waitForNewRows()) return true
  }
  const chooser = panel.querySelector('yt-sort-filter-sub-menu-renderer button, button[aria-haspopup="listbox"], [role="combobox"]:not(select)')
  if (chooser?.getClientRects().length) {
    chooser.click()
    const option = await waitFor(() => findControl(document, '[role="option"], [role="menuitemradio"], tp-yt-paper-item', language.label), signal, 1500)
    if (option) {
      option.click()
      if (await waitForNewRows()) return true
    } else if (chooser.getAttribute('aria-expanded') === 'true') {
      chooser.click()
    }
  }
  return false
}

function scrollContainer(row) {
  for (let parent = row.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.clientHeight > 0 && parent.scrollHeight > parent.clientHeight &&
      /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  }
  return null
}

async function collectTranscript(root, signal) {
  const entries = transcriptRows(root)
  if (!entries.length) throw new Error('Open YouTube’s Show transcript panel and keep its timestamps visible.')
  const scroller = scrollContainer(entries[0].row)
  const lines = new Set(entries.map(({ line }) => line))
  if (scroller) {
    const view = scroller.getBoundingClientRect()
    const first = entries[0].row.getBoundingClientRect()
    const last = entries.at(-1).row.getBoundingClientRect()
    const edgePadding = 24
    const startsNearTop = first.top - view.top + scroller.scrollTop < edgePadding
    const endsNearBottom = scroller.scrollHeight - (last.bottom - view.top + scroller.scrollTop) < edgePadding
    if (!startsNearTop || !endsNearBottom) {
      // Some versions render only the rows near the viewport.
      const oldTop = scroller.scrollTop
      try {
        const step = Math.max(1, scroller.clientHeight * 0.8)
        const deadline = performance.now() + 20000
        for (let top = 0; ; top += step) {
          signal?.throwIfAborted()
          if (performance.now() >= deadline) throw new Error('YouTube only displayed part of this transcript. Try importing a complete SRT instead.')
          scroller.scrollTo({ top, behavior: 'instant' })
          await new Promise((resolve) => setTimeout(resolve, 80))
          for (const { line } of transcriptRows(root)) lines.add(line)
          if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) break
        }
      } finally {
        scroller.scrollTo({ top: oldTop, behavior: 'instant' })
      }
    }
  }
  signal?.throwIfAborted()
  return parseTranscript([...lines].join('\n'))
}

export async function readOpenYouTubeTranscript(signal) {
  const start = transcriptRows()[0]
  return collectTranscript(start?.row.closest(transcriptPanel) ?? document, signal)
}

export async function preloadYouTubeTranscript(signal, language = youtubeCaptionLanguages.english) {
  if (!transcriptRows().length) await openTranscript(signal)
  const start = await waitFor(() => transcriptRows()[0], signal)
  if (!start) throw new Error('YouTube’s transcript did not load.')
  const panel = start.row.closest(transcriptPanel)
  if (!panel || !(await selectTranscriptLanguage(panel, signal, language))) {
    const instructions = language === youtubeCaptionLanguages.english
      ? 'If the open transcript is English, use Load displayed English. You can also translate your Spanish SRT.'
      : 'Load a Spanish SRT if you have one.'
    throw new Error(`YouTube did not expose an identifiable ${language.name} transcript. ${instructions}`)
  }
  return collectTranscript(panel, signal)
}
