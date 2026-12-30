export const subtitleFileTypes = '.srt,.vtt,application/x-subrip,text/vtt,text/plain'

export async function readSubtitleFields(form) {
  const [original] = form.querySelector('#original').files
  const [translation] = form.querySelector('#translation').files
  if (!original) throw new Error('Choose an original subtitle file.')
  const files = translation ? [original, translation] : [original]
  if (files.some((file) => file.size > 2 * 1024 * 1024)) throw new Error('Use subtitle files smaller than 2 MB.')
  const offsetMs = Math.round(Number(form.querySelector('#offset').value) * 1000)
  const captions = await Promise.all(files.map((file) => file.text()))
  return { captions, offsetMs }
}
