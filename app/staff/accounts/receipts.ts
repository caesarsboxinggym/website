import { createClient } from '@/lib/supabase/client'

const BUCKET = 'receipts'
const MAX_EDGE = 1800
const MAX_BYTES = 10 * 1024 * 1024

/**
 * Shrink a phone photo to a sensible size before it is uploaded: a
 * 12-megapixel photo is 4–6 MB, and a receipt reads fine at 1800px. PDFs,
 * and anything the browser cannot draw, go up as they are.
 */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.8))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}

function friendly(message: string) {
  return /bucket not found/i.test(message)
    ? 'Receipt photos have not been switched on in the database yet.'
    : message
}

/** Upload a receipt and return where it is stored. */
export async function uploadReceipt(
  file: File,
  entryDate: string
): Promise<{ path: string } | { error: string }> {
  const body = await shrink(file)
  if (body.size > MAX_BYTES) return { error: 'That file is over 10 MB. Try a photo instead.' }

  const ext = body.type === 'application/pdf' ? 'pdf' : body.type === 'image/jpeg' ? 'jpg' : (file.name.split('.').pop() ?? 'bin').toLowerCase()
  const path = `${entryDate.slice(0, 4)}/${crypto.randomUUID()}.${ext}`

  const { error } = await createClient()
    .storage.from(BUCKET)
    .upload(path, body, { contentType: body.type || file.type, upsert: false })

  return error ? { error: friendly(error.message) } : { path }
}

/** Best effort: a leftover file costs a few hundred KB, nothing worse. */
export async function removeReceipt(path: string) {
  await createClient().storage.from(BUCKET).remove([path])
}

/**
 * Open a receipt in a new tab through a link that expires in five minutes.
 * The tab is opened before the link is fetched, or phones block it as a popup.
 */
export async function openReceipt(path: string): Promise<string | null> {
  const tab = window.open('', '_blank')
  const { data, error } = await createClient().storage.from(BUCKET).createSignedUrl(path, 300)
  if (error || !data) {
    tab?.close()
    return friendly(error?.message ?? 'Could not open the receipt.')
  }
  if (tab) tab.location.href = data.signedUrl
  else window.location.href = data.signedUrl
  return null
}
