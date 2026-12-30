# Subline product specification

## Goal

Watch a video on a phone with readable, synchronized subtitles. A viewer can use the original track, its translation, or both and tap a transcript line to return to that moment.

## First release

1. **Open a video.** Start with a playable Spanish demo, paste an embeddable YouTube URL, or select a local video. Use inline playback on iOS Safari and Android Chrome.
2. **Bring subtitles.** Import UTF-8 SRT or WebVTT as the original track. A timestamped transcript pasted from YouTube is also supported, with cue endings estimated from the next timestamp. Use a same-language reference transcript to align an imported track with YouTube when the timestamps drift.
3. **Add a translation.** Import a second timed track, translate Spanish into English with a local OPUS-MT model, or use a configured DeepL API key for supported languages. DeepL receives the two neighboring original cues on each side when available. Generated cues inherit the original timings.
4. **Watch and navigate.** Toggle Original, Translation, and Dual. Active lines appear below the video inline. A local video's fullscreen control uses the browser's native player with timed subtitles over the picture. Tap a transcript line to seek and use 100 ms timing controls to move both tracks earlier or later. A translated SRT download includes the timing adjustment.
5. **Use it on a phone.** Open the GitHub Pages site from any network or run the Node.js server for LAN or local use. The local player uses the browser's video fullscreen API, including iPhone Safari's video-specific API.

## Sublang integration

[Sublang](https://github.com/aureau/sublang) is the desktop Chrome-extension reference. The app shares its SRT input workflow, neighboring-caption context, DeepL integration, and timing adjustment. The browser app uses its own implementation and accepts the same subtitle files.

YouTube plays through the [official iframe API](https://developers.google.com/youtube/iframe_api_reference). The player starts with captions on and prefers English. YouTube's fullscreen control shows its own captions. Subline can expand the player and imported timed text together with captions below the embed, following the [embedded player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality#overlays-and-frames). The official [caption download endpoint](https://developers.google.com/youtube/v3/docs/captions/download) requires permission to edit the video's captions. The viewer supplies a subtitle file or copies a timestamped transcript where YouTube makes one available. The web alignment corrects offset and steady drift. For a heavily edited video, use subtitle files for the same cut.

## Data and failure handling

Tracks and translation progress live in the current page session. Local video files stay in the browser. On GitHub Pages the translator runs in a browser worker and downloads its model on first use. On Node.js the local translator runs on the host computer. DeepL is available from the Node.js server and receives subtitle text and context only when selected. The key stays on the server.

The app reports invalid subtitle files, unavailable embeds, unsupported local formats, and translation failures. Completed translation lines are kept when a batch fails or is canceled and can be resumed. A complete translation is required before SRT export.

## Acceptance checks

- The demo plays with timed Spanish and English lines at phone width, both inline and as one combined overlay in native video fullscreen.
- An SRT or VTT source and independently timed translation stay synchronized when seeking, including gaps and overlapping cues.
- A timestamped transcript can be pasted when its lines have no explicit ending times.
- An imported SRT can be aligned with matching text from a timestamped YouTube transcript. Playback, transcript seeking, and generated SRT exports use the corrected clock.
- Translating new Spanish text returns English and preserves timestamps. A configured DeepL request includes context.
- Mode changes, timing controls, and export work with a touch interface.
