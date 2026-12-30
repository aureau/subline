const workerUrl = 'https://youtube-srt-worker.peers.workers.dev'
export const workerHealthUrl = `${workerUrl}/health`
const jobIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const videoIdPattern = /^[a-z0-9_-]{11}$/i
const jobStates = new Set(['extracting', 'queued', 'processing', 'completed', 'failed'])
const starting = new Map()
const pending = new Map()

function key(videoId) {
  return `transcription:${videoId}`
}

export async function pendingWorkerJob(videoId) {
  if (!videoIdPattern.test(videoId)) return null
  const stored = pending.get(videoId) ??
    (typeof GM !== 'undefined' && typeof GM.getValue === 'function' ? await GM.getValue(key(videoId)) : null)
  return typeof stored === 'string' && jobIdPattern.test(stored) ? stored : null
}

export async function forgetWorkerJob(videoId, jobId) {
  if (pending.get(videoId) === jobId) pending.delete(videoId)
  if (typeof GM !== 'undefined' && await GM.getValue(key(videoId)) === jobId) await GM.deleteValue(key(videoId))
}

function readJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function connectionError(message) {
  return Object.assign(new Error(message), { showWorkerStatusLink: true })
}

async function request(path, { signal, body } = {}) {
  signal?.throwIfAborted()
  if (typeof GM === 'undefined' || typeof GM.xmlHttpRequest !== 'function') {
    throw connectionError('Update Subline in Userscripts, then allow Userscripts access to the Worker site.')
  }
  let xhr
  let timedOut = false
  const abort = () => xhr?.abort?.()
  try {
    xhr = GM.xmlHttpRequest({
      method: body ? 'POST' : 'GET',
      url: workerUrl + path,
      responseType: 'text',
      timeout: 15000,
      ontimeout() { timedOut = true },
      ...(body && { headers: { 'Content-Type': 'application/json' }, data: JSON.stringify(body) }),
    })
    signal?.addEventListener('abort', abort, { once: true })
    const response = await xhr
    signal?.throwIfAborted()
    const status = response?.status
    if (!status) throw new Error('The request returned no HTTP status.')
    const text = response.responseText ?? response.response
    if (status < 200 || status >= 300) {
      const detail = readJson(text)?.error
      const message = typeof detail === 'string' ? detail.slice(0, 300) : `The Worker returned HTTP ${response.status}.`
      throw Object.assign(new Error(message), { status })
    }
    return text
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof Error && error.status) throw error
    if (timedOut) throw connectionError('The Worker request timed out. Check the Worker status page, then try again.')
    throw connectionError('Safari couldn’t connect to the Worker. Open Worker status and allow Userscripts for that site, then retry.')
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}

function readJob(text, sourceUrl, jobId) {
  const job = readJson(text)?.job
  if (!job || typeof job.id !== 'string' || !jobIdPattern.test(job.id) || (jobId && job.id !== jobId) ||
    job.sourceUrl !== sourceUrl || !jobStates.has(job.status)) {
    throw new Error('The Worker did not return a transcription job for this video.')
  }
  return job
}

async function startJob(videoId, sourceUrl) {
  // A submitted job can outlive the watch page. Save its ID even if polling was stopped.
  const job = readJob(await request('/v1/jobs', { body: { url: sourceUrl } }), sourceUrl)
  pending.set(videoId, job.id)
  try {
    await GM.setValue(key(videoId), job.id)
  } catch {
    // The in-memory ID still allows the current tab to resume the job.
  }
  return job.id
}

async function startOrResume(videoId, sourceUrl, signal) {
  const current = await pendingWorkerJob(videoId)
  signal.throwIfAborted()
  if (current) return current
  if (!starting.has(videoId)) {
    const health = readJson(await request('/health', { signal }))
    if (!health?.ok) throw new Error('The Worker did not report a healthy status.')
    if (!health.extractorConfigured) {
      throw connectionError('The Worker is online and needs its audio extractor configured. Use Load YouTube Spanish when captions already exist.')
    }
    signal.throwIfAborted()
    const alreadyStarted = pending.get(videoId)
    if (alreadyStarted) return alreadyStarted
    if (!starting.has(videoId)) {
      const created = startJob(videoId, sourceUrl).finally(() => starting.delete(videoId))
      starting.set(videoId, created)
    }
  }
  return starting.get(videoId)
}

function waitForStatus(signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, 5000)
    function done() {
      signal.removeEventListener('abort', abort)
      resolve()
    }
    function abort() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

function statusText(job) {
  if (job.status === 'extracting') return 'Extracting audio…'
  if (job.status === 'queued') return 'Transcription queued…'
  return job.chunkCount > 0
    ? `Transcribing audio chunk ${Math.min(job.completedChunks + 1, job.chunkCount)} of ${job.chunkCount}…`
    : 'Transcribing audio…'
}

export async function generateSpanishSrt(videoId, signal, onStatus, resumeId) {
  if (!videoIdPattern.test(videoId)) throw new Error('Open a YouTube watch page first.')
  const sourceUrl = `https://www.youtube.com/watch?v=${videoId}`
  const jobId = resumeId ?? await startOrResume(videoId, sourceUrl, signal)
  if (!jobIdPattern.test(jobId)) throw new Error('The saved transcription job ID is invalid.')
  const path = `/v1/jobs/${jobId}`
  const deadline = Date.now() + 20 * 60 * 1000
  while (Date.now() < deadline) {
    let job
    try {
      job = readJob(await request(path, { signal }), sourceUrl, jobId)
    } catch (error) {
      if (error.status === 404) await forgetWorkerJob(videoId, jobId)
      throw error
    }
    if (job.status === 'failed') {
      await forgetWorkerJob(videoId, jobId)
      throw new Error(job.error || 'The transcription failed.')
    }
    if (job.status === 'completed') {
      onStatus('Loading the finished Spanish SRT…')
      return { jobId, srt: await request(`${path}/download`, { signal }) }
    }
    onStatus(statusText(job))
    await waitForStatus(signal)
  }
  throw new Error('The job is still on the Worker. Tap Generate Spanish SRT to check it again.')
}
