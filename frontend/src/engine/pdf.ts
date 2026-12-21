/** Text from a PDF, read on this device. Loaded only when someone picks a PDF. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { ApiError } from '../lib/errors'
import { clean } from './documents'
import { len } from './py'

const MAX_PAGES = 12
const TIMEOUT_MS = 8000

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export async function readPdf(data: Uint8Array): Promise<{ text: string; pages: number; pages_read: number; truncated: boolean }> {
  const task = pdfjs.getDocument({ data, disableFontFace: true, stopAtErrors: false, verbosity: 0 })
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(422, 'PARSE_TIMEOUT', 'Reading this document took too long.',
      'Upload a shorter document or paste the relevant sections.')), TIMEOUT_MS)
  })
  try {
    return await Promise.race([read(task), timeout])
  } catch (e) {
    if (e instanceof ApiError) throw e
    if ((e as Error).name === 'PasswordException') {
      throw new ApiError(422, 'PDF_ENCRYPTED', 'This PDF is password-protected.', 'Save an unprotected copy, upload a .txt file, or paste the text.')
    }
    throw new ApiError(422, 'PDF_UNREADABLE', 'This PDF could not be read.', 'Export it again as a PDF, upload a .txt file, or paste the text instead.')
  } finally {
    clearTimeout(timer)
    void task.destroy()
  }
}

async function read(task: pdfjs.PDFDocumentLoadingTask) {
  const doc = await task.promise
  const parts: string[] = []
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
    try {
      const { items } = await (await doc.getPage(n)).getTextContent()
      parts.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join(''))
    } catch {
      parts.push('') // one damaged page shouldn't lose the rest
    }
  }
  const text = clean(parts.join('\n'))
  if (len(text) < 40) {
    throw new ApiError(422, 'PDF_NO_TEXT', 'No selectable text was found — this looks like a scanned or image-only PDF.',
      'Paste the text, or upload a text-based PDF or .txt file. (Local OCR is not included.)')
  }
  return { text, pages: doc.numPages, pages_read: Math.min(doc.numPages, MAX_PAGES), truncated: doc.numPages > MAX_PAGES }
}
