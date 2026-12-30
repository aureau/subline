import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const metadata = `// ==UserScript==
// @name         Subline Fullscreen Subtitles
// @namespace    https://aureau.github.io/subline/
// @version      0.2.6
// @description  Load and sync fullscreen subtitles on the native YouTube video.
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://youtube.com/*
// @inject-into  content
// @run-at       document-idle
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.xmlHttpRequest
// @connect      youtube-srt-worker.peers.workers.dev
// ==/UserScript==`

export function buildUserscript(output) {
  return build({
    entryPoints: [fileURLToPath(new URL('safari/userscript.js', import.meta.url))],
    outfile: fileURLToPath(output),
    bundle: true,
    format: 'iife',
    target: 'safari16',
    loader: { '.css': 'text' },
    banner: { js: metadata },
  })
}
