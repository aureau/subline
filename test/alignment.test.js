import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alignSubtitleTrack, fitSubtitleAlignment } from '../public/alignment.js'
import { createTrack, transcriptRows } from '../public/subtitles.js'

const lines = [
  'La música empieza muy temprano.',
  'Salimos por el camino viejo.',
  'El puerto está lleno de barcos.',
  'Nos quedamos cerca del mercado.',
  'Hoy regresamos por la otra calle.',
]

function makeTrack(captions, shift = 0, rate = 1) {
  return createTrack(captions.map((text, index) => ({
    startMs: shift + index * 10000 * rate,
    endMs: shift + (index * 10000 + 2000) * rate,
    text,
  })))
}

test('corrects offset and drift despite differences in punctuation and caption text', () => {
  const original = makeTrack(lines)
  const reference = makeTrack([
    'La musica empieza muy temprano',
    'Salimos por el camino viejo!',
    'El puerto esta lleno de barcos grandes',
    'Nos quedamos cerca del mercado',
    'Hoy regresamos por la otra calle',
  ], 4500, 1.025)
  const alignment = fitSubtitleAlignment(original, reference)
  assert.deepEqual(alignment, { rate: 1.025, shiftMs: 4500, matches: 5 })
  const corrected = alignSubtitleTrack(original, alignment)
  assert.deepEqual(corrected.cues.map((cue) => cue.startMs), [4500, 14750, 25000, 35250, 45500])
  assert.equal(corrected.cues[2].text, lines[2])
  assert.equal(corrected.cues[2].endMs, 27050)
  assert.equal(original.cues[0].startMs, 0)
})

test('rejects an unrelated transcript and ambiguous repeated dialogue', () => {
  const original = makeTrack(lines)
  assert.equal(fitSubtitleAlignment(original, makeTrack(Array(5).fill('Nos quedamos cerca del mercado.'))), null)
  assert.equal(fitSubtitleAlignment(original, makeTrack(Array(5).fill('This text is from a different video.'))), null)
})

test('clips cues before video start and keeps generated lines paired with their shifted originals', () => {
  const original = makeTrack(lines)
  const generated = createTrack(original.cues.map((cue, originIndex) => ({ ...cue, text: 'English ' + originIndex, originIndex })))
  const clock = { rate: 1, shiftMs: -11000 }
  const corrected = alignSubtitleTrack(original, clock)
  assert.equal(corrected.cues.length, 4)
  assert.equal(corrected.cues[0].startMs, 0)
  assert.equal(corrected.cues[0].endMs, 1000)
  const rows = transcriptRows(corrected, alignSubtitleTrack(generated, clock))
  assert.equal(rows[0].source.text, lines[1])
  assert.equal(rows[0].translations[0].text, 'English 1')
})
