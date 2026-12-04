import fs from 'fs/promises'
import path from 'path'
import { connectToDatabase, isMongoConfigured } from './mongodb'
import { NoteAttachment } from './types'

const LOCAL_FILES_DIR = path.join(process.cwd(), 'data', 'note-files')
const SAFE_FILE_ID_RE = /^file_[a-zA-Z0-9_-]+$/

export interface StoredNoteFile {
  id: string
  name: string
  mime_type: string
  size: number
  data_base64: string
  uploaded_at: string
}

export function isValidFileId(fileId: string): boolean {
  return SAFE_FILE_ID_RE.test(fileId)
}

async function writeLocalNoteFile(file: StoredNoteFile): Promise<void> {
  try {
    await fs.mkdir(LOCAL_FILES_DIR, { recursive: true })
    await fs.writeFile(
      path.join(LOCAL_FILES_DIR, `${file.id}.json`),
      JSON.stringify(file),
      'utf-8'
    )
  } catch (err) {
    console.error('Error writing local note file backup:', err)
  }
}

async function readLocalNoteFile(fileId: string): Promise<StoredNoteFile | null> {
  if (!isValidFileId(fileId)) return null
  try {
    const raw = await fs.readFile(path.join(LOCAL_FILES_DIR, `${fileId}.json`), 'utf-8')
    return JSON.parse(raw) as StoredNoteFile
  } catch {
    return null
  }
}

async function deleteLocalNoteFiles(fileIds: string[]): Promise<void> {
  await Promise.all(
    fileIds
      .filter((id) => isValidFileId(id))
      .map((id) => fs.unlink(path.join(LOCAL_FILES_DIR, `${id}.json`)).catch(() => {}))
  )
}

export async function saveNoteFile(input: {
  name: string
  mime_type: string
  buffer: Buffer
}): Promise<NoteAttachment> {
  const id = `file_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const uploadedAt = new Date().toISOString()

  const doc: StoredNoteFile = {
    id,
    name: input.name,
    mime_type: input.mime_type || 'application/octet-stream',
    size: input.buffer.length,
    data_base64: input.buffer.toString('base64'),
    uploaded_at: uploadedAt,
  }

  const tasks: Promise<unknown>[] = [writeLocalNoteFile(doc)]

  if (isMongoConfigured()) {
    const mongo = await connectToDatabase()
    if (mongo) {
      tasks.push(mongo.db.collection('note_files').insertOne({ ...doc }))
    }
  }

  await Promise.all(tasks)

  return {
    id,
    name: doc.name,
    mime_type: doc.mime_type,
    size: doc.size,
    uploaded_at: uploadedAt,
  }
}

export async function getNoteFile(fileId: string): Promise<StoredNoteFile | null> {
  if (!isValidFileId(fileId)) return null

  if (isMongoConfigured()) {
    const mongo = await connectToDatabase()
    if (mongo) {
      try {
        const doc = await mongo.db.collection('note_files').findOne({ id: fileId })
        if (doc) {
          return {
            id: String(doc.id),
            name: String(doc.name || 'document'),
            mime_type: String(doc.mime_type || 'application/octet-stream'),
            size: Number(doc.size || 0),
            data_base64: String(doc.data_base64 || ''),
            uploaded_at: String(doc.uploaded_at || ''),
          }
        }
      } catch (err) {
        console.error('Error reading note file from MongoDB:', err)
      }
    }
  }

  return readLocalNoteFile(fileId)
}

export async function deleteNoteFiles(fileIds: string[]): Promise<void> {
  const validIds = fileIds.filter((id) => isValidFileId(id))
  if (validIds.length === 0) return

  const tasks: Promise<unknown>[] = [deleteLocalNoteFiles(validIds)]

  if (isMongoConfigured()) {
    const mongo = await connectToDatabase()
    if (mongo) {
      tasks.push(
        mongo.db.collection('note_files').deleteMany({ id: { $in: validIds } })
      )
    }
  }

  await Promise.all(tasks)
}
