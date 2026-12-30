const timecode = String.raw`(?:\d{1,4}:)?\d{2}:\d{2}[,.]\d{3}`
const timing = new RegExp(`^(${timecode})[ \\t]+-->[ \\t]+(${timecode})(?:[ \\t].*)?$`)
const transcriptTiming = /^(?:(\d{1,4}):)?(\d{1,3}):(\d{2})(?:\s+(.*))?$/
const namedEntities = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '\u200e', rlm: '\u200f' }

function parseTimecode(value) {
  const parts = value.replace(',', '.').split(':').map(Number)
  const [hours = 0, minutes, seconds] = parts.length === 3 ? parts : [0, ...parts]
  if (minutes >= 60 || seconds >= 60) return NaN
  return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000)
}

function cleanText(value) {
  return value
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/?(?:[iburscv]|ruby|rt|font|lang)(?=[\s.>])[^>]*>|<\d[\d:.,]*>/gi, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
      if (entity[0] !== '#') return Object.hasOwn(namedEntities, entity) ? namedEntities[entity] : match
      const hex = entity[1].toLowerCase() === 'x'
      const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match
    })
    .trim()
}

function normalize(input) {
  return input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
}

export function createTrack(cues = []) {
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs)
  let latestEnd = 0
  return {
    cues: sorted,
    ends: sorted.map((cue) => (latestEnd = Math.max(latestEnd, cue.endMs))),
  }
}

function checkedTrack(cues, message) {
  if (!cues.length) throw new Error(message)
  if (cues.length > 12000) throw new Error('Use a subtitle track with 12,000 lines or fewer.')
  return createTrack(cues)
}

export function parseSubtitles(input) {
  const normalized = normalize(input)
  const isVtt = /^WEBVTT(?:[ \t\n]|$)/.test(normalized)
  const cues = []
  for (const block of normalized.split(/\n[ \t]*\n+/)) {
    if (isVtt && /^(?:WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(block)) continue
    const lines = block.split('\n')
    const position = timing.test(lines[0]?.trim()) ? 0 : 1
    const match = lines[position]?.trim().match(timing)
    if (!match) continue
    const startMs = parseTimecode(match[1])
    const endMs = parseTimecode(match[2])
    const text = cleanText(lines.slice(position + 1).join('\n'))
    if (endMs > startMs && text) cues.push({ startMs, endMs, text })
  }
  return checkedTrack(cues, 'No timed captions found. Choose a UTF-8 SRT or WebVTT file.')
}

export function parseTranscript(input) {
  if (input.includes('-->')) return parseSubtitles(input)
  const blocks = []
  let current
  for (const line of normalize(input).split('\n')) {
    const match = line.trim().match(transcriptTiming)
    if (match && Number(match[3]) < 60 && (!match[1] || Number(match[2]) < 60)) {
      current = {
        startMs: (Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3])) * 1000,
        lines: match[4] ? [match[4]] : [],
      }
      blocks.push(current)
    } else if (current && line.trim()) {
      current.lines.push(line.trim())
    }
  }
  const readable = blocks.map(({ startMs, lines }) => ({ startMs, text: cleanText(lines.join('\n')) }))
    .filter((cue) => cue.text)
    .sort((a, b) => a.startMs - b.startMs)
  const cues = readable.map((cue, index) => {
    const nextStart = readable[index + 1]?.startMs
    const endMs = nextStart > cue.startMs ? Math.min(nextStart, cue.startMs + 8000) : cue.startMs + 4000
    return { ...cue, endMs }
  })
  return checkedTrack(cues, 'Include timestamps such as 0:12 before each transcript line.')
}

function firstGreater(length, value, at) {
  let left = 0
  let right = length
  while (left < right) {
    const middle = Math.floor((left + right) / 2)
    if (at(middle) <= value) left = middle + 1
    else right = middle
  }
  return left
}

export function activeCues(track, timeMs) {
  const first = firstGreater(track.ends.length, timeMs, (index) => track.ends[index])
  const end = firstGreater(track.cues.length, timeMs, (index) => track.cues[index].startMs)
  return track.cues.slice(first, end).filter((cue) => cue.endMs > timeMs)
}

export function nativeCaptionCues(tracks, offsetMs = 0) {
  const boundaries = new Set()
  for (const track of tracks) {
    for (const cue of track.cues) {
      if (cue.endMs + offsetMs <= 0) continue
      boundaries.add(Math.max(0, cue.startMs + offsetMs))
      boundaries.add(cue.endMs + offsetMs)
    }
  }
  const timeline = [...boundaries].sort((a, b) => a - b)
  const captions = []
  for (let index = 0; index + 1 < timeline.length; index++) {
    const startMs = timeline[index]
    const endMs = timeline[index + 1]
    const text = tracks.flatMap((track) => activeCues(track, startMs - offsetMs))
      .map((cue) => cue.text)
      .join('\n')
    if (!text) continue
    const previous = captions.at(-1)
    if (previous?.endMs === startMs && previous.text === text) previous.endMs = endMs
    else captions.push({ startMs, endMs, text })
  }
  return captions
}

export function transcriptRows(original, translation) {
  const rows = original.cues.map((cue) => ({ startMs: cue.startMs, source: cue, translations: [] }))
  const extras = []
  for (const cue of translation.cues) {
    let match = cue.originIndex ?? -1
    const paired = original.cues[match]
    if (paired?.startMs !== cue.startMs || paired?.endMs !== cue.endMs) match = -1
    if (match < 0) {
      const first = firstGreater(original.ends.length, cue.startMs, (index) => original.ends[index])
      let bestDuration = 0
      for (let i = first; i < original.cues.length && original.cues[i].startMs < cue.endMs; i++) {
        const source = original.cues[i]
        const overlap = Math.min(source.endMs, cue.endMs) - Math.max(source.startMs, cue.startMs)
        if (overlap > bestDuration) {
          bestDuration = overlap
          match = i
        }
      }
    }
    if (rows[match]) rows[match].translations.push(cue)
    else extras.push({ startMs: cue.startMs, translations: [cue] })
  }
  return rows.concat(extras).sort((a, b) => a.startMs - b.startMs)
}

const pad = (value, width = 2) => String(value).padStart(width, '0')

export function formatClock(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return (hours ? `${hours}:` : '') + `${pad(minutes)}:${pad(seconds % 60)}`
}

function formatSrtTime(ms) {
  const value = Math.round(Math.max(0, ms))
  const clock = formatClock(value)
  const fullClock = clock.length === 5 ? `00:${clock}` : clock.padStart(8, '0')
  return `${fullClock},${pad(value % 1000, 3)}`
}

export function toSrt(track, offsetMs = 0) {
  return track.cues.filter((cue) => cue.endMs + offsetMs > 0)
    .map((cue, index) => `${index + 1}\n${formatSrtTime(cue.startMs + offsetMs)} --> ${formatSrtTime(cue.endMs + offsetMs)}\n${cue.text}\n`)
    .join('\n')
}

export function contextFor(cues, index) {
  return [...cues.slice(Math.max(0, index - 2), index), ...cues.slice(index + 1, index + 3)]
    .map((cue) => cue.text)
    .join('\n')
}
