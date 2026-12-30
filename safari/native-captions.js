import { createTrack, nativeCaptionCues, parseSubtitles } from '../public/subtitles.js'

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
    const caption = new VTTCue(cue.startMs / 1000, cue.endMs / 1000, cue.text)
    caption.align = 'center'
    caption.size = 90
    track.addCue(caption)
  }
  session.video = video
  session.track = track
  track.mode = 'showing'
  video.addEventListener('webkitbeginfullscreen', showFullscreenCaptions)
}

export function loadNativeCaptions(captions, offsetMs) {
  const videoId = currentVideoId()
  if (!videoId || !playerVideo()) throw new Error('Open a YouTube watch page and load the video first.')
  if (!globalThis.VTTCue) throw new Error('Safari’s native caption API is unavailable on this page.')
  const tracks = captions.map((input, index) => {
    const style = index === 0 ? 'subline-original' : 'subline-translation'
    const { cues } = parseSubtitles(input)
    return createTrack(cues.map((cue) => {
      const text = cue.text.replace(/[&<>]/g, (character) => escaped[character])
      return { ...cue, text: `<c.${style}>${text}</c>` }
    }))
  })
  const cues = nativeCaptionCues(tracks, Number.isFinite(offsetMs) ? offsetMs : 0)
  if (!cues.length) throw new Error('No subtitles remain after the timing shift.')
  clearInterval(timer)
  clearTrack()
  session = { videoId, cues }
  refreshTrack()
  timer = setInterval(refreshTrack, 500)
}
