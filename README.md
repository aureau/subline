# Subline

Watch a local video or an embeddable YouTube video with synchronized original and translated subtitles on your phone.

## Open on your phone

Use [Subline on GitHub Pages](https://aureau.github.io/subline/). The hosted app translates Spanish into English in the browser. The first translation downloads about 120 MB of model files. Your local video and subtitle text stay on the device.

For a local video or the demo, tap **Fullscreen** next to **Dual**. The browser's native video player puts your selected subtitles over the picture, including both languages in Dual. The fullscreen player lists them as **Subline subtitles**.

For an embedded YouTube video, the player opens with captions on and prefers English. Use YouTube's caption menu to select **Auto-translate** when available. Use YouTube's own fullscreen button for its captions or Subline's **Expand player and subtitles** to keep imported tracks visible below the embed. [YouTube player parameters](https://developers.google.com/youtube/player_parameters#cc_lang_pref) · [Embedded player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality#overlays-and-frames)

## Run the local server

1. Install Node.js 22.9 or newer and run `npm ci` in this folder.
2. Run `npm run start:lan` and keep the terminal open.
3. Connect your phone and computer to the same network. Open the printed **Phone address** for your computer's Wi-Fi or Ethernet interface in Safari or Chrome. Use `http://localhost:3000` on the host computer.

On a single computer, `npm start` listens only on loopback. The LAN mode is intended for a trusted network. Anyone who can reach it can use its configured translation provider. Change the port in `.env` when needed.

## Watch with your own subtitles

1. Tap **Open video** and choose a local file or open a YouTube link.
2. In **Subtitle tracks**, import your original SRT or WebVTT. To copy from YouTube, use **Show transcript** when available, keep its timestamps, and paste the text with **Paste transcript**.
3. If the imported timings drift during a YouTube video, choose **Sync to YouTube** and paste a timestamped transcript in the same language as the source file. The app aligns the imported source and its generated translations. The timing buttons adjust either track in 100 ms steps.
4. Import an existing timed translation, or choose **Translate track** to generate one. **Dual** shows both Subline tracks. Tap a transcript line to seek. **Save SRT** downloads the translation with the applied timing.

The included Spanish demo has a voiced clip and a prepared English translation. Open **Translate track** on the demo to try the model on its original captions. Local files and imported tracks live in the current browser session.

## Translation

- **Local model** supports Spanish to English without a key. The hosted app runs it on the viewing device. When served with Node.js the model runs on the host computer, with about 250 MB cached in `.cache/models`.
- **DeepL** adds contextual translation and more language pairs on the local server. Copy `.env.example` to `.env`, set `DEEPL_API_KEY`, and restart the host. Free keys ending in `:fx` use the free endpoint. Set `DEEPL_PLAN=free` or `DEEPL_PLAN=pro` to override detection.

Run `npm test` for the subtitle parsing, timing, transcript alignment, URL, and DeepL request tests. Run `npm run build:pages` to generate the static build in `dist/`. The GitHub Actions workflow tests, builds, and deploys that directory on pushes to `main`. Product scope and acceptance checks are in [SPEC.md](SPEC.md).

The [mobile YouTube fullscreen notes](MOBILE-FULLSCREEN.md) cover the browser limits, the Safari extension prototype, and how to test it on an iPhone.

Subline follows the [Sublang](https://github.com/aureau/sublang) SRT and contextual translation workflow. The [OPUS-MT model](https://huggingface.co/Helsinki-NLP/opus-mt-es-en) (CC BY 4.0) uses the [Xenova ONNX build](https://huggingface.co/Xenova/opus-mt-es-en) in the browser and the [ONNX Community build](https://huggingface.co/onnx-community/opus-mt-es-en) on the server. The demo has an original script, a generated still, and narration produced with [Piper's es_MX Claude voice](https://huggingface.co/rhasspy/piper-voices/tree/main/es/es_MX/claude/high).
