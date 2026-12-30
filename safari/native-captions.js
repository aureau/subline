import { alignSubtitleTrack, fitSubtitleAlignment } from '../public/alignment.js'
import { createTrack, nativeCaptionCues, parseSubtitles, parseTranscript } from '../public/subtitles.js'
import {
  mirrorYouTubeCaptions, preloadYouTubeTranscript, readOpenYouTubeTranscript, youtubeCaptionLanguages,
} from './youtube-captions.js'

const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const englishTrackLoaded = 'YouTube English track loaded below the original subtitles.'
const englishMirrored = 'YouTube English is showing below the original when the lines overlap.'
const liveCaptionTop = 74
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
  session?.stopMirroring?.()
  if (session) session.stopMirroring = null
  if (!session?.track) return
  session.track.mode = 'disabled'
  session.video.removeEventListener('webkitbeginfullscreen', showFullscreenCaptions)
  session.track = null
  session.video = null
}

function showFullscreenCaptions() {
  if (session?.track) session.track.mode = 'showing'
}

function makeNativeCue(cue, liveEnglish) {
  const caption = new VTTCue(cue.startMs / 1000, cue.endMs / 1000, cue.text)
  caption.align = 'center'
  caption.size = liveEnglish ? 96 : 90
  if (liveEnglish) {
    // Anchor the top so the original stays in place when English wraps or clears.
    caption.snapToLines = false
    caption.line = liveCaptionTop
    caption.lineAlign = 'start'
  }
  return caption
}

function writeCues(track, cues, mode, liveEnglish) {
  track.mode = 'hidden'
  const previousCues = track.cues
  while (previousCues?.length) track.removeCue(previousCues[previousCues.length - 1])
  const nativeCues = cues.map((cue) => makeNativeCue(cue, liveEnglish))
  for (const cue of nativeCues) track.addCue(cue)
  track.mode = mode
  return nativeCues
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
  session.nativeCues = writeCues(track, session.cues, 'showing', Boolean(session.mirrorEnglish))
  session.video = video
  session.track = track
  video.addEventListener('webkitbeginfullscreen', showFullscreenCaptions)
  startMirroring(session)
}

export function currentCaptionSession() {
  return session?.videoId === currentVideoId() ? session : null
}

function getSession() {
  const active = currentCaptionSession()
  if (!active) throw new Error('Load an original subtitle file first.')
  return active
}

function styledCue(cue, style) {
  const text = cue.text.replace(/[&<>]/g, (character) => escaped[character])
  return { ...cue, text: `<c.${style}>${text}</c>` }
}

function styledTrack(track, style) {
  return createTrack(track.cues.map((cue) => styledCue(cue, style)))
}

function buildCues({ original, translated, generatedEnglish, videoTranslation, mirrorEnglish, alignment, offsetMs }) {
  const clock = { rate: alignment?.rate ?? 1, shiftMs: (alignment?.shiftMs ?? 0) + offsetMs }
  const source = alignSubtitleTrack(original, clock)
  const paired = generatedEnglish ?? translated
  const target = !mirrorEnglish && (videoTranslation ?? (paired && alignSubtitleTrack(paired, clock)))
  const tracks = [styledTrack(source, 'subline-original')]
  if (target) tracks.push(styledTrack(target, 'subline-translation'))
  const cues = nativeCaptionCues(tracks)
  if (!cues.length) throw new Error('No subtitles remain after the timing shift.')
  return cues
}

function restoreLiveCues(active) {
  if (!active.livePatch) return
  for (const cue of active.livePatch.added) active.track.removeCue(cue)
  for (const cue of active.livePatch.original) active.track.addCue(cue)
  active.livePatch = null
}

function renderLiveCaption(active) {
  restoreLiveCues(active)
  const caption = active.liveCaption
  if (!caption || active.track?.mode !== 'showing') return false

  // Replace only the cues overlapping this live line. The rest stay timed on the video.
  const original = []
  const source = active.cues.filter((cue, index) => {
    const overlaps = cue.startMs < caption.endMs && cue.endMs > caption.startMs
    if (overlaps) original.push(active.nativeCues[index])
    return overlaps
  })
  const english = createTrack([styledCue(caption, 'subline-translation.subline-live-translation')])
  const added = nativeCaptionCues([createTrack(source), english]).map((cue) => makeNativeCue(cue, true))
  for (const cue of original) active.track.removeCue(cue)
  for (const cue of added) active.track.addCue(cue)
  active.livePatch = { added, original }
  return true
}

function startMirroring(active) {
  if (!active.mirrorEnglish || active.stopMirroring || !active.video) return
  const video = active.video
  const notify = active.mirrorEnglish
  let received = false
  const stopPageMirror = mirrorYouTubeCaptions(video, (caption) => {
    if (currentCaptionSession() !== active && caption) return false
    active.liveCaption = caption
    const showing = renderLiveCaption(active)
    if (showing && !received) {
      received = true
      notify(englishMirrored)
    }
    return showing
  })
  function tryNativeEnglish() {
    if (currentCaptionSession() !== active) return
    if (attachNativeEnglish(active, findSubtitleTrack(video, youtubeCaptionLanguages.english, true))) notify(englishTrackLoaded)
  }
  video.textTracks.addEventListener('change', tryNativeEnglish)
  video.addEventListener('timeupdate', tryNativeEnglish)
  active.stopMirroring = () => {
    video.textTracks.removeEventListener('change', tryNativeEnglish)
    video.removeEventListener('timeupdate', tryNativeEnglish)
    stopPageMirror()
  }
}

function updateSession(changes) {
  const active = getSession()
  const updated = { ...active, ...changes }
  const cues = buildCues(updated)
  if (active.youtubeTrack !== updated.youtubeTrack) restoreYouTubeTrack()
  if (active.mirrorEnglish !== updated.mirrorEnglish) {
    active.stopMirroring?.()
    active.stopMirroring = null
  }
  restoreLiveCues(active)
  Object.assign(active, changes, { cues })
  if (active.youtubeTrack?.mode === 'showing') active.youtubeTrack.mode = 'hidden'
  if (!active.track) {
    refreshTrack()
    return
  }
  active.nativeCues = writeCues(active.track, cues, active.track.mode, Boolean(active.mirrorEnglish))
  renderLiveCaption(active)
  startMirroring(active)
}

function startSession(next) {
  if (!globalThis.VTTCue) throw new Error('Safari’s native caption API is unavailable on this page.')
  const cues = buildCues(next)
  clearInterval(timer)
  restoreYouTubeTrack()
  clearTrack()
  session = { ...next, cues }
  refreshTrack()
  timer = setInterval(refreshTrack, 500)
  return session
}

export function loadNativeCaptions(captions, offsetMs) {
  const videoId = currentVideoId()
  if (!videoId || !playerVideo()) throw new Error('Open a YouTube watch page and load the video first.')
  const [original, translated] = captions.map(parseSubtitles)
  if (!original) throw new Error('Choose an original subtitle file.')
  return startSession({ videoId, original, translated, offsetMs: Number.isFinite(offsetMs) ? offsetMs : 0 })
}

export function loadGeneratedSpanish(videoId, srt) {
  if (videoId !== currentVideoId()) throw new Error('The video changed. Reopen it to load the Spanish SRT.')
  const original = parseSubtitles(srt)
  const videoTranslation = currentCaptionSession()?.videoTranslation
  return startSession({ videoId, original, videoTranslation, offsetMs: 0 })
}

export function restoreNativeCaptions(saved) {
  if (saved.videoId !== currentVideoId()) return null
  const english = saved.english ? createTrack(saved.english) : null
  return startSession({
    videoId: saved.videoId,
    original: createTrack(saved.original),
    ...(saved.englishOnVideoClock ? { videoTranslation: english } : { generatedEnglish: english }),
    alignment: saved.alignment,
    offsetMs: saved.offsetMs,
  })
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

function findSubtitleTrack(video, language, showingOnly = false) {
  const tracks = Array.from(video?.textTracks ?? []).filter((track) => track !== nativeTracks.get(video) &&
    ['subtitles', 'captions'].includes(track.kind) &&
    (language.code.test(track.language) || language.label.test(track.label)) && track.cues?.length)
  return tracks.find((track) => track.mode === 'showing') ?? (showingOnly ? null : tracks[0])
}

function readNativeTrack(track) {
  const cues = []
  for (const cue of Array.from(track.cues ?? [])) {
    const startMs = Math.round(cue.startTime * 1000)
    const endMs = Math.round(cue.endTime * 1000)
    const text = (cue.getCueAsHTML?.().textContent ?? cue.text ?? '').trim()
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs && text) cues.push({ startMs, endMs, text })
  }
  return cues.length ? createTrack(cues) : null
}

function findFullSubtitleTrack(video, language) {
  const track = findSubtitleTrack(video, language)
  const duration = video?.duration
  const cues = track?.cues
  // A rolling native track may only hold the cues close to the playhead.
  if (!Number.isFinite(duration) || duration <= 0 || !cues?.length ||
    cues[0].startTime > duration * 0.1 || cues[cues.length - 1].endTime < duration * 0.9) return null
  return track
}

export async function preloadSpanishCaptions(videoId, signal) {
  const language = youtubeCaptionLanguages.spanish
  const native = findFullSubtitleTrack(playerVideo(), language)
  const original = (native && readNativeTrack(native)) ?? await preloadYouTubeTranscript(signal, language)
  signal.throwIfAborted()
  if (videoId !== currentVideoId()) throw new Error('The video changed. Load Spanish subtitles again.')
  return startSession({ videoId, original, offsetMs: 0 })
}

function attachNativeEnglish(active, youtubeTrack) {
  const english = youtubeTrack && readNativeTrack(youtubeTrack)
  if (!english) return false
  const suppressedTrack = youtubeTrack.mode === 'showing' || youtubeTrack === active.youtubeTrack ? youtubeTrack : null
  updateSession({ videoTranslation: english, youtubeTrack: suppressedTrack, mirrorEnglish: null })
  showFullscreenCaptions()
  return true
}

export function useVideoEnglish(onCaption) {
  const active = getSession()
  if (attachNativeEnglish(active, findSubtitleTrack(playerVideo(), youtubeCaptionLanguages.english))) return englishTrackLoaded
  showFullscreenCaptions()
  updateSession({ videoTranslation: null, youtubeTrack: null, mirrorEnglish: onCaption })
  return active.liveCaption ? englishMirrored : 'Waiting for YouTube. Keep English captions on and play until a line appears.'
}

export function useTranslatedTranscript(input) {
  updateSession({ videoTranslation: parseTranscript(input), mirrorEnglish: null })
  showFullscreenCaptions()
}

export async function useOpenEnglishTranscript(signal, automatic = false) {
  const active = getSession()
  if (automatic) {
    const native = findFullSubtitleTrack(playerVideo(), youtubeCaptionLanguages.english)
    if (attachNativeEnglish(active, native)) return native.cues.length
  }
  const track = await (automatic ? preloadYouTubeTranscript(signal) : readOpenYouTubeTranscript(signal))
  signal.throwIfAborted()
  if (currentCaptionSession() !== active) throw new Error('The video or subtitle file changed. Load English again.')
  updateSession({ videoTranslation: track, mirrorEnglish: null })
  showFullscreenCaptions()
  return track.cues.length
}

export function useGeneratedEnglish(original, translations) {
  const active = getSession()
  if (active.original !== original) throw new Error('The subtitle file changed. Translate it again.')
  const generatedEnglish = createTrack(original.cues.map((cue, index) => ({ ...cue, text: translations[index] })))
  updateSession({ generatedEnglish, videoTranslation: null, mirrorEnglish: null })
  showFullscreenCaptions()
}

export function stopVideoEnglish() {
  updateSession({ generatedEnglish: null, videoTranslation: null, youtubeTrack: null, mirrorEnglish: null })
  showFullscreenCaptions()
}
