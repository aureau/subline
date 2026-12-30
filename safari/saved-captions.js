const version = 1
let pendingWrite = Promise.resolve()

function key(videoId) {
  return `subtitles:${videoId}`
}

function storage() {
  if (typeof GM === 'undefined' || typeof GM.getValue !== 'function' ||
    typeof GM.setValue !== 'function' || typeof GM.deleteValue !== 'function') {
    throw new Error('Userscripts storage is unavailable. Subtitles can still play in this tab.')
  }
  return GM
}

function write(operation) {
  const result = pendingWrite.then(operation)
  pendingWrite = result.catch(() => {})
  return result
}

function validCues(cues) {
  return Array.isArray(cues) && cues.length && cues.every((cue) =>
    cue && Number.isFinite(cue.startMs) && cue.startMs >= 0 &&
    Number.isFinite(cue.endMs) && cue.endMs > cue.startMs && typeof cue.text === 'string' && cue.text.trim())
}

export function snapshotCaptions(active, includeOriginalOnly = false) {
  const english = active.videoTranslation ?? active.generatedEnglish ?? active.translated
  if ((!english && !includeOriginalOnly) || active.mirrorEnglish) return null
  return {
    version, videoId: active.videoId,
    original: active.original.cues, english: english?.cues ?? null, englishOnVideoClock: Boolean(active.videoTranslation),
    offsetMs: active.offsetMs, alignment: active.alignment ?? null,
  }
}

export async function getSavedCaptions(videoId) {
  await pendingWrite
  const entry = await storage().getValue(key(videoId))
  if (!entry || entry.version !== version || entry.videoId !== videoId ||
    !validCues(entry.original) || (entry.english !== null && !validCues(entry.english)) || !Number.isFinite(entry.offsetMs) ||
    typeof entry.englishOnVideoClock !== 'boolean') return null
  const alignment = entry.alignment
  if (alignment !== null && (!alignment || !Number.isFinite(alignment.rate) ||
    alignment.rate < 0.92 || alignment.rate > 1.08 || !Number.isFinite(alignment.shiftMs))) return null
  return entry
}

export function saveCaptions(entry) {
  return write(() => storage().setValue(key(entry.videoId), entry))
}

export function forgetCaptions(videoId) {
  return write(() => storage().deleteValue(key(videoId)))
}
