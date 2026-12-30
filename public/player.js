import { addIcon, iconButton } from './icons.js'
import { formatClock, nativeCaptionCues } from './subtitles.js'

const vttEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }

export function parseYouTubeLink(value) {
  const idPattern = /^[\w-]{11}$/
  const input = value.trim()
  if (idPattern.test(input)) return { id: input, start: 0 }
  const message = 'Enter a YouTube video link or an 11-character video ID.'
  let url
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`)
  } catch {
    throw new Error(message)
  }
  const [section, videoId] = url.pathname.split('/').filter(Boolean)
  let id
  if (url.hostname === 'youtu.be') id = section
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
    if (section === 'watch') id = url.searchParams.get('v')
    if (['shorts', 'embed', 'live'].includes(section)) id = videoId
  }
  if (!id || !idPattern.test(id)) throw new Error(message)
  const time = url.searchParams.get('t') ?? url.searchParams.get('start') ?? ''
  const parts = time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i)
  const start = parts ? Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0) : Number(time)
  return { id, start: Number.isSafeInteger(start) && start > 0 ? start : 0 }
}

export function localPlayer(container, { src, poster, title }, onTime, onError) {
  container.classList.remove('youtube')
  const video = document.createElement('video')
  video.src = src
  video.preload = 'metadata'
  video.playsInline = true
  video.setAttribute('aria-label', title)
  if (poster) video.poster = poster
  const overlay = iconButton('hero-play', 'play', 'Play video')
  const toggle = iconButton('icon-button', 'play', 'Play')
  const mute = iconButton('icon-button', 'volume', 'Mute')
  const progress = document.createElement('input')
  progress.type = 'range'
  progress.min = 0
  progress.max = 1
  progress.step = 0.1
  progress.value = 0
  progress.setAttribute('aria-label', 'Video position')
  const clock = document.createElement('span')
  clock.className = 'elapsed'
  const controls = document.createElement('div')
  controls.className = 'media-video-controls'
  controls.append(toggle, progress, clock, mute)
  container.replaceChildren(video, overlay, controls)
  let frame
  let nativeTrack
  let showingFullscreen = false
  let subtitleTracks = []
  let subtitleOffset = 0

  function update() {
    const duration = Number.isFinite(video.duration) ? video.duration : 0
    const ms = video.currentTime * 1000
    progress.max = duration
    progress.disabled = !duration
    progress.value = video.currentTime
    const elapsed = formatClock(ms)
    clock.textContent = `${elapsed} / ${formatClock(duration * 1000)}`
    progress.setAttribute('aria-valuetext', elapsed)
    onTime(ms)
  }

  function trackFrame() {
    update()
    if (!video.paused && !video.ended) frame = requestAnimationFrame(trackFrame)
  }

  function updateControls() {
    cancelAnimationFrame(frame)
    const playing = !video.paused && !video.ended
    overlay.hidden = playing
    toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play')
    addIcon(toggle, playing ? 'pause' : 'play')
    trackFrame()
  }

  function togglePlayback() {
    if (!video.paused) {
      video.pause()
    } else {
      video.play().catch((error) => {
        if (error.name !== 'AbortError') onError('Playback could not start. Try an MP4 with H.264 video.')
      })
    }
  }

  function updateNativeCaptions() {
    if (!window.VTTCue) return
    if (!nativeTrack) {
      if (!subtitleTracks.some((track) => track.cues.length)) return
      nativeTrack = video.addTextTrack('subtitles', 'Subline subtitles')
      nativeTrack.mode = showingFullscreen ? 'showing' : 'hidden'
    }
    const mode = nativeTrack.mode
    if (mode === 'disabled') nativeTrack.mode = 'hidden'
    const existing = nativeTrack.cues
    while (existing?.length) nativeTrack.removeCue(existing[existing.length - 1])
    for (const cue of nativeCaptionCues(subtitleTracks, subtitleOffset)) {
      const text = cue.text.replace(/[&<>]/g, (character) => vttEntities[character])
      nativeTrack.addCue(new VTTCue(cue.startMs / 1000, cue.endMs / 1000, text))
    }
    nativeTrack.mode = mode
  }

  function leaveNativeFullscreen() {
    if (!showingFullscreen) return
    showingFullscreen = false
    if (nativeTrack) nativeTrack.mode = 'disabled'
    video.controls = false
  }

  function onFullscreenChange() {
    if (document.fullscreenElement !== video) leaveNativeFullscreen()
  }

  async function enterFullscreen() {
    if (showingFullscreen) return
    onError('')
    const standardFullscreen = document.fullscreenEnabled && video.requestFullscreen
    if (!standardFullscreen && video.readyState < 1) {
      onError('Start the video, then try fullscreen again.')
      return
    }
    try {
      updateNativeCaptions()
      showingFullscreen = true
      if (nativeTrack) nativeTrack.mode = 'showing'
      video.controls = true
      if (standardFullscreen) {
        await video.requestFullscreen({ navigationUI: 'hide' })
      } else if (typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen()
      } else {
        throw new Error('This browser does not support native video fullscreen.')
      }
    } catch {
      leaveNativeFullscreen()
      onError(video.readyState < 1
        ? 'Start the video, then try fullscreen again.'
        : 'The browser could not open native fullscreen for this video.')
    }
  }

  for (const evt of ['play', 'pause', 'ended']) video.addEventListener(evt, updateControls)
  for (const evt of ['loadedmetadata', 'durationchange', 'seeked', 'timeupdate']) video.addEventListener(evt, update)
  video.addEventListener('error', () => onError('This video could not be played. Try an MP4 with H.264 video.'))
  video.addEventListener('fullscreenchange', onFullscreenChange)
  video.addEventListener('webkitendfullscreen', leaveNativeFullscreen)
  overlay.addEventListener('click', togglePlayback)
  toggle.addEventListener('click', togglePlayback)
  mute.addEventListener('click', () => {
    video.muted = !video.muted
    mute.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute')
    addIcon(mute, video.muted ? 'mute' : 'volume')
  })
  progress.addEventListener('input', () => {
    video.currentTime = Number(progress.value)
    update()
  })
  update()

  return {
    enterFullscreen,
    setSubtitles(tracks, offsetMs) {
      if (subtitleOffset === offsetMs && subtitleTracks.length === tracks.length &&
          subtitleTracks.every((track, index) => track === tracks[index])) return
      subtitleTracks = tracks
      subtitleOffset = offsetMs
      if (showingFullscreen) updateNativeCaptions()
    },
    seek(ms) {
      video.currentTime = Math.min(ms / 1000, video.duration || Infinity)
      update()
    },
    destroy() {
      leaveNativeFullscreen()
      video.pause()
      video.removeAttribute('src')
      video.load()
      cancelAnimationFrame(frame)
      container.replaceChildren()
      if (src.startsWith('blob:')) URL.revokeObjectURL(src)
    },
  }
}

let apiPromise
function youtubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  apiPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      clearTimeout(timeout)
      script.remove()
      reject(new Error('YouTube could not be reached. Check your connection and reopen the video.'))
    }
    const timeout = setTimeout(fail, 12000)
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout)
      resolve(window.YT)
    }
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = fail
    document.head.append(script)
  }).catch((error) => {
    apiPromise = undefined
    throw error
  })
  return apiPromise
}

export function youtubePlayer(container, { id, start }, onTime, onError) {
  let player
  let clock
  let readyTimeout
  let pendingSeek
  let destroyed = false
  let ready = false
  container.classList.add('youtube')
  const iframe = document.createElement('iframe')
  iframe.title = 'YouTube video player'
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share'
  iframe.allowFullscreen = true
  const params = new URLSearchParams({
    enablejsapi: '1', playsinline: '1', cc_load_policy: '1', cc_lang_pref: 'en',
    origin: location.origin, start: String(start),
  })
  iframe.src = `https://www.youtube.com/embed/${id}?${params}`
  container.replaceChildren(iframe)
  const controls = document.createElement('div')
  controls.className = 'youtube-playback'
  controls.hidden = true
  const toggle = iconButton('button', 'play', 'Play YouTube video')
  const toggleText = document.createElement('span')
  toggleText.textContent = 'Play'
  toggle.append(toggleText)
  controls.append(toggle)
  container.after(controls)
  toggle.addEventListener('click', () => {
    if (player?.getPlayerState() === 1) player.pauseVideo()
    else player?.playVideo()
  })

  function seek(ms) {
    if (!ready) pendingSeek = ms
    else player.seekTo(ms / 1000, true)
    onTime(ms)
  }

  youtubeApi().then((api) => {
    if (destroyed) return
    readyTimeout = setTimeout(() => onError('The YouTube player is taking longer to load.'), 12000)
    player = new api.Player(iframe, {
      events: {
        onReady(event) {
          if (destroyed) return
          clearTimeout(readyTimeout)
          onError('')
          ready = true
          controls.hidden = false
          if (pendingSeek !== undefined) seek(pendingSeek)
          let lastTime
          clock = setInterval(() => {
            const time = event.target.getCurrentTime() * 1000
            if (Number.isFinite(time) && lastTime !== time) {
              lastTime = time
              onTime(time)
            }
          }, 100)
        },
        onStateChange(event) {
          if (destroyed) return
          const playing = event.data === api.PlayerState.PLAYING
          toggle.setAttribute('aria-label', playing ? 'Pause YouTube video' : 'Play YouTube video')
          addIcon(toggle, playing ? 'pause' : 'play')
          toggleText.textContent = playing ? 'Pause' : 'Play'
          toggle.append(toggleText)
          if (playing) onError('')
        },
        onAutoplayBlocked() {
          if (!destroyed) onError('Tap Play inside the YouTube player to start playback.')
        },
        onError() {
          if (destroyed) return
          clearTimeout(readyTimeout)
          controls.hidden = true
          onError('This YouTube video is unavailable here. Try another video that allows embeds.')
        },
      },
    })
  }).catch((error) => {
    if (!destroyed) onError(error.message)
  })

  return {
    seek,
    destroy() {
      destroyed = true
      clearTimeout(readyTimeout)
      clearInterval(clock)
      player?.destroy()
      controls.remove()
      container.replaceChildren()
    },
  }
}
