import { addIcon } from './icons.js'

export function setupFullscreen(player, button, openVideoFullscreen) {
  const background = document.querySelectorAll('.site-header, .intro, .transcript-card, .tracks-card')
  let active = false
  let native = false
  let isYouTube = false

  function updateButton() {
    const label = active ? 'Exit expanded view' : isYouTube ? 'Expand player and subtitles' : 'Enter fullscreen'
    button.setAttribute('aria-label', label)
    button.title = label
    addIcon(button, active ? 'shrink' : 'fullscreen')
  }

  function showFullscreen(show) {
    active = show
    document.documentElement.classList.toggle('watch-fullscreen', show)
    player.classList.toggle('fullscreen-player', show)
    if (show) {
      player.setAttribute('role', 'dialog')
      player.setAttribute('aria-modal', 'true')
    } else {
      player.removeAttribute('role')
      player.removeAttribute('aria-modal')
    }
    for (const element of background) element.inert = show
    updateButton()
    button.focus({ preventScroll: true })
  }

  async function exit() {
    if (!active) return
    if (document.fullscreenElement === player) {
      try {
        await document.exitFullscreen()
      } catch {
        // Keep the page layout usable if the browser exited on its own.
      }
    }
    if (active) showFullscreen(false)
  }

  button.addEventListener('click', async () => {
    if (active) return exit()
    if (!isYouTube) return openVideoFullscreen()
    showFullscreen(true)
    if (document.fullscreenEnabled && player.requestFullscreen) {
      try {
        await player.requestFullscreen({ navigationUI: 'hide' })
      } catch {
        // The same player and captions already fill the page viewport.
      }
    }
  })
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === player) {
      native = true
      if (!active) void document.exitFullscreen().catch(() => {})
    } else if (native && !document.fullscreenElement) {
      native = false
      if (active) showFullscreen(false)
    }
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && active && !document.fullscreenElement) void exit()
  })
  return {
    exit,
    setSource(kind) {
      isYouTube = kind === 'youtube'
      updateButton()
    },
  }
}
