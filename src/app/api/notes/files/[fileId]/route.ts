import { NextRequest, NextResponse } from 'next/server'
import { deleteNoteFiles, getNoteFile, isValidFileId } from '@/lib/note-files'

const SAFE_INLINE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'text/plain',
])

function buildContentDisposition(filename: string, inline: boolean): string {
  const cleanName = (filename || 'document')
    .replace(/[\r\n"]/g, '_')
    .trim() || 'document'
  const asciiFallback = cleanName.replace(/[^\x20-\x7E]/g, '_')
  const encoded = encodeURIComponent(cleanName)
  const disposition = inline ? 'inline' : 'attachment'
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params
  if (!isValidFileId(fileId)) {
    return NextResponse.json({ error: 'Invalid file id' }, { status: 400 })
  }

  const file = await getNoteFile(fileId)
  if (!file) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  const buffer = Buffer.from(file.data_base64, 'base64')
  const wantInline = req.nextUrl.searchParams.get('inline') === '1'
  const canInline = wantInline && SAFE_INLINE_TYPES.has(file.mime_type.toLowerCase())

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': file.mime_type || 'application/octet-stream',
      'Content-Length': String(buffer.length),
      'Content-Disposition': buildContentDisposition(file.name, canInline),
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params
  if (!isValidFileId(fileId)) {
    return NextResponse.json({ error: 'Invalid file id' }, { status: 400 })
  }

  await deleteNoteFiles([fileId])
  return NextResponse.json({ ok: true })
}
