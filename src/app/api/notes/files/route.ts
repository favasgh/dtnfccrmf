import { NextRequest, NextResponse } from 'next/server'
import { saveNoteFile } from '@/lib/note-files'

const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024 // 4 MB safe limit for serverless + MongoDB

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData()
    const fileEntry = formData.get('file')

    if (!fileEntry || !(fileEntry instanceof File)) {
      return NextResponse.json({ error: 'No document file provided' }, { status: 400 })
    }

    if (fileEntry.size === 0) {
      return NextResponse.json({ error: 'Uploaded file is empty' }, { status: 400 })
    }

    if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: `File "${fileEntry.name}" exceeds the 4 MB limit per document` },
        { status: 413 }
      )
    }

    const arrayBuffer = await fileEntry.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    const attachment = await saveNoteFile({
      name: fileEntry.name || 'document',
      mime_type: fileEntry.type || 'application/octet-stream',
      buffer,
    })

    return NextResponse.json({ attachment }, { status: 201 })
  } catch (err) {
    console.error('Error uploading note document:', err)
    return NextResponse.json({ error: 'Failed to upload document' }, { status: 500 })
  }
}
