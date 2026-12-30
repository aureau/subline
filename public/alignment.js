import { createTrack } from './subtitles.js'

function describeCue(cue) {
  const tokens = cue.text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? []
  const bigrams = new Set(tokens.slice(1).map((word, index) => `${tokens[index]} ${word}`))
  return { startMs: cue.startMs, words: new Set(tokens), bigrams }
}

function similarity(first, second) {
  let shared = 0
  for (const word of first) if (second.has(word)) shared++
  return shared / (first.size + second.size - shared)
}

function matchCues(original, reference) {
  const indexed = new Map()
  const referenceCues = reference.cues.map(describeCue)
  for (const cue of referenceCues) {
    for (const bigram of cue.bigrams) {
      if (!indexed.has(bigram)) indexed.set(bigram, [])
      indexed.get(bigram).push(cue)
    }
  }

  const matches = new Map()
  for (const source of original.cues.map(describeCue)) {
    if (source.words.size < 3) continue
    const candidates = new Set()
    for (const bigram of source.bigrams) {
      const found = indexed.get(bigram)
      if (!found || found.length > 24) continue
      for (const cue of found) candidates.add(cue)
    }
    let closest
    let best = 0
    let secondBest = 0
    for (const candidate of candidates) {
      const score = similarity(source.words, candidate.words)
      if (score > best) {
        secondBest = best
        best = score
        closest = candidate
      } else if (score > secondBest) {
        secondBest = score
      }
    }
    if (best < 0.6 || best - secondBest < 0.1) continue
    const videoMs = closest.startMs
    if (!matches.has(videoMs) || matches.get(videoMs).score < best) {
      matches.set(videoMs, { subtitleMs: source.startMs, videoMs, score: best })
    }
  }
  return [...matches.values()].sort((a, b) => a.subtitleMs - b.subtitleMs)
}

function median(numbers) {
  const sorted = numbers.sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function fitClock(matches) {
  const stride = Math.ceil(matches.length / 50)
  const sample = matches.filter((_, index) => index % stride === 0 || index === matches.length - 1)
  const rates = []
  for (let i = 0; i < sample.length; i++) {
    for (let j = i + 1; j < sample.length; j++) {
      const span = sample[j].subtitleMs - sample[i].subtitleMs
      if (span >= 8000) rates.push((sample[j].videoMs - sample[i].videoMs) / span)
    }
  }
  const estimated = rates.length ? median(rates) : 1
  const rate = estimated >= 0.92 && estimated <= 1.08 && Math.abs(estimated - 1) >= 0.001 ? estimated : 1
  const shiftMs = median(matches.map(({ subtitleMs, videoMs }) => videoMs - subtitleMs * rate))
  return { rate, shiftMs }
}

export function fitSubtitleAlignment(original, reference) {
  const matches = matchCues(original, reference)
  if (matches.length < 3) return null
  const clock = fitClock(matches)
  const inliers = matches.filter(({ subtitleMs, videoMs }) => Math.abs(subtitleMs * clock.rate + clock.shiftMs - videoMs) <= 1200)
  if (inliers.length < 3 || inliers.length / matches.length < 0.65) return null
  // Timing follows the reference clock. A positive shift delays the imported SRT.
  return { ...fitClock(inliers), matches: inliers.length }
}

export function alignSubtitleTrack(track, { rate, shiftMs }) {
  const cues = []
  for (const cue of track.cues) {
    const startMs = Math.max(0, Math.round(cue.startMs * rate + shiftMs))
    const endMs = Math.round(cue.endMs * rate + shiftMs)
    if (endMs > startMs) cues.push({ ...cue, startMs, endMs })
  }
  return createTrack(cues)
}
