import { nativeCaptionCues, parseSubtitles } from '../public/subtitles.js'

const extension = globalThis.browser ?? globalThis.chrome
const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const nativeTracks = new WeakMap()
let session
let timer

function currentVideoId() {
  if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v')
  return null
}

function playerVideo() {
  return document.querySelector('video.html5-main-video') ?? document.querySelector('video')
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

function refreshTrack() {
  if (!session) return
  if (session.videoId !== currentVideoId()) {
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
  track.mode = 'hidden'
  const previousCues = track.cues
  while (previousCues?.length) track.removeCue(previousCues[previousCues.length - 1])
  for (const cue of session.cues) {
    const text = cue.text.replace(/[&<>]/g, (character) => escaped[character])
    track.addCue(new VTTCue(cue.startMs / 1000, cue.endMs / 1000, text))
  }
  session.video = video
  session.track = track
  track.mode = 'showing'
  video.addEventListener('webkitbeginfullscreen', showFullscreenCaptions)
}

extension.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type !== 'SUBLINE_FULLSCREEN_TRACK') return
  try {
    const videoId = currentVideoId()
    if (!videoId || !playerVideo()) throw new Error('Open a YouTube watch page and load the video first.')
    if (!globalThis.VTTCue) throw new Error('Safari’s native caption API is unavailable on this page.')
    const tracks = message.captions.map(parseSubtitles)
    const cues = nativeCaptionCues(tracks, Number.isFinite(message.offsetMs) ? message.offsetMs : 0)
    if (!cues.length) throw new Error('No subtitles remain after the timing shift.')
    clearInterval(timer)
    clearTrack()
    session = { videoId, cues }
    refreshTrack()
    timer = setInterval(refreshTrack, 500)
    reply({ ok: true })
  } catch (error) {
    reply({ ok: false, error: error.message })
  }
})
