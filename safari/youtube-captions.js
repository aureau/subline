import { parseTranscript } from '../public/subtitles.js'

const captionLayer = '.ytp-caption-window-container, #ytp-caption-window-container'
const mirrored = 'data-subline-mirrored-captions'
const liveCueDurationMs = 8000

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

export function readOpenYouTubeTranscript() {
  const lines = []
  const rows = document.querySelectorAll('transcript-segment-view-model, ytd-transcript-segment-renderer')
  for (const row of rows) {
    const timestamp = row.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp')
    if (!timestamp?.getClientRects().length) continue
    const time = timestamp.textContent.trim()
    const text = row.querySelector('span[role="text"], .segment-text')?.textContent.replace(/\s+/g, ' ').trim()
    if (time && text) lines.push(`${time} ${text}`)
  }
  if (!lines.length) throw new Error('Open YouTube’s Show transcript panel and select English there first.')
  return parseTranscript(lines.join('\n'))
}
