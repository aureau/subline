# YouTube subtitles in mobile fullscreen

The first iPhone test is a Safari Web Extension that adds a native subtitle track to the existing video on the YouTube watch page. Run that test before committing to a standalone iOS app.

## What Sublang already does

Sublang imports local SRTs, watches the real video clock, and mounts its caption UI in YouTube's player. Its current code matches a YouTube transcript to the SRT and caches a timing map by video and subtitle file. DeepL requests run in the extension background and take a user-supplied key. Its automated transcript lookup relies on YouTube page internals. [Sublang source reviewed](https://github.com/aureau/sublang/tree/69076c6049c1dec74cfbd96caaf89fce772d876a)

## What each approach can show

| Approach | Fullscreen and subtitles |
| --- | --- |
| GitHub Pages | Native YouTube fullscreen shows YouTube captions. The expanded Subline view synchronizes the user's SRT below the embed. Google documents a caption language preference and an initial on/off setting, with no documented way to inject SRT or request Auto-translate from the parent page. [Player parameters](https://developers.google.com/youtube/player_parameters#cc_lang_pref) · [IFrame API](https://developers.google.com/youtube/iframe_api_reference#onApiChange) · [Embed rules](https://developers.google.com/youtube/terms/required-minimum-functionality#overlays-and-frames) |
| Safari Web Extension | A content script on the watch page can reach the actual video element after the user grants access. Native WebVTT cues can carry both languages together. Whether the YouTube watch page keeps the added track in iPhone's native fullscreen needs a device test. [Safari Web Extensions](https://developer.apple.com/documentation/SafariServices/safari-web-extensions) · [Apple video playback guidance](https://developer.apple.com/documentation/webkit/delivering-video-content-for-safari) |
| iOS app with an official YouTube embed | A web view can use the iPhone's native full-screen controller. The embedded player still has the same caption API and overlay rules. A native player works for video files or streams the app is authorized to play directly. [WKWebView media settings](https://developer.apple.com/documentation/webkit/wkwebviewconfiguration/allowsinlinemediaplayback) · [App Review Guidelines §5.2](https://developer.apple.com/app-store/review/guidelines/#intellectual-property) |
| Videos you can edit | Timed SRT files can be uploaded as YouTube caption tracks. YouTube displays uploaded captions in its own fullscreen player. The official caption API requires authorization to manage the video. [Caption upload](https://developers.google.com/youtube/v3/docs/captions/insert) · [Caption download permissions](https://developers.google.com/youtube/v3/docs/captions/download) |

Opening Subline as a Home Screen web app can give the expanded view more room. Native fullscreen for the YouTube embed still belongs to its player. [Apple Home Screen web apps](https://support.apple.com/guide/iphone/turn-a-website-into-an-app-iphea86e5236/ios)

## Translation

For the web app, use YouTube's caption menu for English or Auto-translate where available. GitHub Pages uses the on-device Spanish-to-English model for translating the imported SRT. DeepL uses the existing Node backend with a user-supplied key because DeepL blocks requests directly from ordinary browser pages. Both translators can export a timed SRT. [YouTube caption language settings](https://support.google.com/youtube/answer/100078?hl=en&co=GENIE.Platform%3DiOS#zippy=%2Cselect-a-language) · [DeepL browser requests](https://developers.deepl.com/docs/best-practices/cors-requests)

## Use Subline in Userscripts

1. Install the [Subline userscript](https://aureau.github.io/subline/subline.user.js), open a YouTube watch page in Safari, and load an original SRT from the **Subline** menu.
2. Tap **0.1 s earlier** or **0.1 s later** to adjust timing immediately. To set an offset from dialogue, pause at the start of a spoken line, then open **Resync** and match the corresponding subtitle. **Sync from a transcript** can also correct timing drift with a timestamped transcript in the original language.
3. Choose **Add an English line → Preload YouTube English** to read a timed track or open and read YouTube's transcript panel where available. If English is only available through Auto-translate in playback, choose **Translate Spanish SRT** to generate an English track on the device. The model downloads on first use (about 120 MB), and Subline adds the track when the whole file is ready. You can also paste a timestamped English transcript or load an English SRT alongside the original.
4. To reuse YouTube's on-screen captions during playback, turn on English and choose **Mirror live captions → Use YouTube English**. Live English depends on YouTube continuing to update its caption layer in fullscreen. Pasted and borrowed English follow the video clock, while a translated copy of the original SRT shifts with it.

**Load YouTube Spanish** can also use a Spanish caption track or transcript that YouTube exposes on the watch page. It saves the Spanish track and makes it available for English translation in Subline. On videos with neither source, import a Spanish SRT.

For a video spoken in Spanish, **Generate Spanish SRT** submits the current watch URL to the ytsrt Worker, follows the job, and loads and saves the finished track. The browser can resume checking a submitted job after reopening the same video. The Worker needs its HTTP media extractor deployed with `EXTRACTOR_URL` and `PUBLIC_BASE_URL` set. [ytsrt media extractor](https://github.com/aureau/ytsrt/tree/master/services/media-extractor) · [Worker health](https://youtube-srt-worker.peers.workers.dev/health)

For a Safari connection error, tap **Open Worker status**. On that page, use Safari’s **Page Menu → Manage Extensions** to allow Userscripts on the Worker’s site, then retry from YouTube. The Worker status page reports whether the audio extractor is configured. [Safari extension settings](https://support.apple.com/guide/iphone/get-extensions-iphab0432bf6/ios)

When the hosted Worker requests an access token, enter the configured Worker token in Subline. Userscripts remembers the token on that device after the Worker accepts it.

Subline saves both tracks and their timing in Userscripts when you generate, preload, paste, or import timed English. Reopen the same video in Safari with that Userscripts installation to resume with the saved tracks. Use **Forget saved subtitles** in the Subline menu to remove the saved copy for the current video.

Sublang also looks up transcripts automatically, saves timing maps, offers individual line translation with DeepL, and provides caption layout controls. The userscript uses Safari's native caption rendering in fullscreen.

## Test the Safari prototype

1. Build the extension resources with `npm run build:safari`. Package the contents of `dist-safari/` through App Store Connect's web packager or with `xcrun safari-web-extension-packager dist-safari --ios-only` on a Mac. The web packager and TestFlight use an Apple Developer Program account. [Apple packaging instructions](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect)
2. Install the packaged build on an iPhone, enable the extension for YouTube in Safari, and open a watch page. Load an SRT and optionally a second timed file in the extension popup.
3. Enter YouTube fullscreen, select **Subline subtitles** if prompted, then seek forward and back. Verify the lines follow the video, remain visible in landscape, and disappear when opening a different video.

The prototype adds timed text to the current video and limits the test to YouTube watch pages. Real iPhone native fullscreen, signing, and distribution are pending.
