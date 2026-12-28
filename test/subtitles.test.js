import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeCues, contextFor, createTrack, nativeCaptionCues, parseSubtitles, parseTranscript, toSrt, transcriptRows } from '../public/subtitles.js'
import { parseYouTubeLink } from '../public/player.js'

test('imports SRT with BOM, mixed labels, line breaks, and exact cue edges', () => {
  const track = parseSubtitles('\uFEFFodd-number\r\n00:00:01,100 --> 00:00:02,000\r\n<i>Hola</i>\r\nMundo\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nOtro')
  assert.deepEqual(track.cues.map((cue) => cue.text), ['Hola\nMundo', 'Otro'])
  assert.equal(activeCues(track, 1099).length, 0)
  assert.equal(activeCues(track, 1100)[0].text, 'Hola\nMundo')
  assert.equal(activeCues(track, 2000).length, 0)
  assert.equal(activeCues(track, 3050)[0].text, 'Otro')
})

test('imports VTT styles, voice tags, and overlapping cue times', () => {
  const track = parseSubtitles('WEBVTT\n\nNOTE transcript\nignore\n\nalpha\n00:01.000 --> 00:06.000 position:20%\n<v Speaker>Sing &amp; dance\n\n00:02.000 --> 00:03.000\n<c.yellow>Overlay</c>')
  assert.deepEqual(activeCues(track, 2500).map((cue) => cue.text), ['Sing & dance', 'Overlay'])
  assert.deepEqual(activeCues(track, 5000).map((cue) => cue.text), ['Sing & dance'])
  assert.throws(() => parseSubtitles('an untimed line'), /No timed captions/)
})

test('parses timestamped transcripts without filling long silences', () => {
  const track = parseTranscript('Transcript\n0:00\nPrimera línea\nextra\n0:03 Segunda línea\n\n0:45\nTercera línea')
  assert.deepEqual(track.cues, [
    { startMs: 0, endMs: 3000, text: 'Primera línea\nextra' },
    { startMs: 3000, endMs: 11000, text: 'Segunda línea' },
    { startMs: 45000, endMs: 49000, text: 'Tercera línea' },
  ])
})

test('aligns separately timed tracks and preserves translation-only cues', () => {
  const original = createTrack([
    { startMs: 0, endMs: 500, text: 'Uno' },
    { startMs: 600, endMs: 2000, text: 'Dos' },
  ])
  const translation = createTrack([
    { startMs: 400, endMs: 1300, text: 'Two' },
    { startMs: 2400, endMs: 2900, text: 'Three' },
  ])
  const rows = transcriptRows(original, translation)
  assert.equal(rows[0].translations.length, 0)
  assert.equal(rows[1].translations[0].text, 'Two')
  assert.equal(rows[2].translations[0].text, 'Three')
  assert.equal(activeCues(translation, 420)[0].text, 'Two')
})

test('creates one native caption with both lines only for the duration of their overlap', () => {
  const original = createTrack([{ startMs: 100, endMs: 1800, text: 'Hola' }])
  const translation = createTrack([
    { startMs: 600, endMs: 2000, text: 'Hello' },
    { startMs: 2700, endMs: 3300, text: 'Goodbye' },
  ])
  assert.deepEqual(nativeCaptionCues([original, translation], -200), [
    { startMs: 0, endMs: 400, text: 'Hola' },
    { startMs: 400, endMs: 1600, text: 'Hola\nHello' },
    { startMs: 1600, endMs: 1800, text: 'Hello' },
    { startMs: 2500, endMs: 3100, text: 'Goodbye' },
  ])
})

test('exports SRT with padding, offsets, and skipped negative cues', () => {
  const track = createTrack([
    { startMs: 0, endMs: 100, text: 'Skip' },
    { startMs: 150, endMs: 1800, text: 'Hello' },
    { startMs: 3600200, endMs: 3601000, text: 'Later' },
  ])
  assert.equal(toSrt(track, -200),
    '1\n00:00:00,000 --> 00:00:01,600\nHello\n\n2\n01:00:00,000 --> 01:00:00,800\nLater\n')
})

test('takes two caption lines on each side for DeepL context', () => {
  const cues = ['uno', 'dos', 'tres', 'cuatro', 'cinco'].map((text) => ({ text }))
  assert.equal(contextFor(cues, 2), 'uno\ndos\ncuatro\ncinco')
  assert.equal(contextFor(cues, 0), 'dos\ntres')
  assert.equal(contextFor(cues, 4), 'tres\ncuatro')
})

test('accepts YouTube links and timestamps and rejects unrelated domains', () => {
  const id = 'abcDEF_-123'
  assert.deepEqual(parseYouTubeLink(`https://youtu.be/${id}?t=1m32s`), { id, start: 92 })
  assert.deepEqual(parseYouTubeLink(`youtube.com/watch?v=${id}&start=50`), { id, start: 50 })
  assert.deepEqual(parseYouTubeLink(`m.youtube.com/shorts/${id}`), { id, start: 0 })
  assert.throws(() => parseYouTubeLink(`https://youtube.com.example.com/watch?v=${id}`), /YouTube video link/)
})
