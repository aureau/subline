import { alignSubtitleTrack, fitSubtitleAlignment } from '../public/alignment.js'
import { createTrack, nativeCaptionCues, parseSubtitles, parseTranscript } from '../public/subtitles.js'

const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const nativeTracks = new WeakMap()
let session
let timer

export function currentVideoId() {
  if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v')
  return null
}

function playerVideo() {
  return document.querySelector('video.html5-main-video') ?? document.querySelector('video')
}

export function currentVideoTimeMs() {
  return Math.round((playerVideo()?.currentTime ?? 0) * 1000)
}

function clearTrack() {
  if (!session?.track) return
  session.track.mode = 'disabled'
  session.video.removeEventListener('webkitbeginfullscreen', showFullscreenCaptions)
  session.track = null
  session.video = null
}

function showFullscreenCaptions() {
  if (session?.track) session.track.mode = 'showing'
}

function writeCues(track, cues, mode = 'showing') {
  track.mode = 'hidden'
  const previousCues = track.cues
  while (previousCues?.length) track.removeCue(previousCues[previousCues.length - 1])
  for (const cue of cues) {
    const caption = new VTTCue(cue.startMs / 1000, cue.endMs / 1000, cue.text)
    caption.align = 'center'
    caption.size = 90
    track.addCue(caption)
  }
  track.mode = mode
}

function restoreYouTubeTrack() {
  if (session?.youtubeTrack?.mode === 'hidden') session.youtubeTrack.mode = 'showing'
}

function refreshTrack() {
  if (!session) return
  if (session.videoId !== currentVideoId()) {
    restoreYouTubeTrack()
    clearTrack()
    session = null
    clearInterval(timer)
    return
  }
  const video = playerVideo()
  if (!video || video.closest('.ad-showing, .ad-interrupting')) {
    clearTrack()
    return
  }
  if (session.video === video) return

  clearTrack()
  const track = nativeTracks.get(video) ?? video.addTextTrack('subtitles', 'Subline subtitles')
  nativeTracks.set(video, track)
  writeCues(track, session.cues)
  session.video = video
  session.track = track
  video.addEventListener('webkitbeginfullscreen', showFullscreenCaptions)
}

export function currentCaptionSession() {
  return session?.videoId === currentVideoId() ? session : null
}

function getSession() {
  const active = currentCaptionSession()
  if (!active) throw new Error('Load an original subtitle file first.')
  return active
}

function styledTrack(track, style) {
  return createTrack(track.cues.map((cue) => {
    const text = cue.text.replace(/[&<>]/g, (character) => escaped[character])
    return { ...cue, text: `<c.${style}>${text}</c>` }
  }))
}

function buildCues({ original, translated, videoTranslation, alignment, offsetMs }) {
  const clock = { rate: alignment?.rate ?? 1, shiftMs: (alignment?.shiftMs ?? 0) + offsetMs }
  const source = alignSubtitleTrack(original, clock)
  const target = videoTranslation ?? (translated && alignSubtitleTrack(translated, clock))
  const tracks = [styledTrack(source, 'subline-original')]
  if (target) tracks.push(styledTrack(target, 'subline-translation'))
  const cues = nativeCaptionCues(tracks)
  if (!cues.length) throw new Error('No subtitles remain after the timing shift.')
  return cues
}

function updateSession(changes) {
  const active = getSession()
  const updated = { ...active, ...changes }
  const cues = buildCues(updated)
  if (active.youtubeTrack !== updated.youtubeTrack) restoreYouTubeTrack()
  Object.assign(active, updated, { cues })
  if (active.youtubeTrack?.mode === 'showing') active.youtubeTrack.mode = 'hidden'
  if (active.track) writeCues(active.track, cues, active.track.mode)
  else refreshTrack()
}

export function loadNativeCaptions(captions, offsetMs) {
  const videoId = currentVideoId()
  if (!videoId || !playerVideo()) throw new Error('Open a YouTube watch page and load the video first.')
  if (!globalThis.VTTCue) throw new Error('Safari’s native caption API is unavailable on this page.')
  const [original, translated] = captions.map(parseSubtitles)
  if (!original) throw new Error('Choose an original subtitle file.')
  const next = { videoId, original, translated, offsetMs: Number.isFinite(offsetMs) ? offsetMs : 0 }
  const cues = buildCues(next)
  clearInterval(timer)
  restoreYouTubeTrack()
  clearTrack()
  session = { ...next, cues }
  refreshTrack()
  timer = setInterval(refreshTrack, 500)
}

export function adjustNativeOffset(offsetMs) {
  if (!Number.isFinite(offsetMs)) throw new Error('Enter a timing offset in seconds.')
  updateSession({ offsetMs })
}

export function resyncToPlayhead(cueIndex) {
  const active = getSession()
  const cue = active.original.cues[cueIndex]
  if (!cue) throw new Error('Choose the subtitle matching the current line.')
  const startMs = cue.startMs * (active.alignment?.rate ?? 1) + (active.alignment?.shiftMs ?? 0)
  const offsetMs = Math.round(currentVideoTimeMs() - startMs)
  adjustNativeOffset(offsetMs)
  return offsetMs
}

export function resyncToTranscript(input) {
  const reference = parseTranscript(input)
  const alignment = fitSubtitleAlignment(getSession().original, reference)
  if (!alignment) throw new Error('Could not match enough lines. Use a timestamped transcript in the SRT’s language.')
  updateSession({ alignment, offsetMs: 0 })
  return alignment.matches
}

export function resetNativeSync() {
  updateSession({ alignment: null, offsetMs: 0 })
}

export function useVideoEnglish() {
  const active = getSession()
  const video = playerVideo()
  const tracks = Array.from(video?.textTracks ?? [])
  const english = tracks.filter((track) => track !== active.track && track !== nativeTracks.get(video) &&
    ['subtitles', 'captions'].includes(track.kind) &&
    (/^en(?:-|$)/i.test(track.language) || /^English\b/i.test(track.label)) && track.cues?.length)
  const youtubeTrack = english.find((track) => track.mode === 'showing') ?? english[0]
  if (!youtubeTrack) throw new Error('Turn on English captions in YouTube and try again. If the player keeps them private, import an English SRT or paste an English transcript.')
  const cues = []
  for (const cue of Array.from(youtubeTrack.cues)) {
    const startMs = Math.round(cue.startTime * 1000)
    const endMs = Math.round(cue.endTime * 1000)
    const text = (cue.getCueAsHTML?.().textContent ?? cue.text ?? '').trim()
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs && text) cues.push({ startMs, endMs, text })
  }
  if (!cues.length) throw new Error('The English track has no timed lines available.')
  const suppressedTrack = youtubeTrack.mode === 'showing' || youtubeTrack === active.youtubeTrack ? youtubeTrack : null
  updateSession({ videoTranslation: createTrack(cues), youtubeTrack: suppressedTrack })
  showFullscreenCaptions()
}

export function useTranslatedTranscript(input) {
  updateSession({ videoTranslation: parseTranscript(input) })
  showFullscreenCaptions()
}
