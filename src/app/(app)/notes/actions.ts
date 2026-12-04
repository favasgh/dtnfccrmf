'use server'

import { after } from 'next/server'
import { Note, NoteAttachment, NoteColor } from '@/lib/types'
import { readDB, writeDB } from '@/lib/db'
import { deleteNoteFiles } from '@/lib/note-files'

function scheduleFileCleanup(fileIds: string[]) {
  if (fileIds.length === 0) return
  const task = () => deleteNoteFiles(fileIds).catch((err) => console.error('File cleanup error:', err))
  try {
    after(task)
  } catch {
    void task()
  }
}

export async function getNotes(
  filters?: {
    search?: string
    pinnedOnly?: boolean
  },
  forceFresh = false
): Promise<Note[]> {
  const db = await readDB(forceFresh)
  let list = [...(db.notes || [])]

  if (filters?.pinnedOnly) {
    list = list.filter((n) => n.pinned)
  }

  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase()
    list = list.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.attachments || []).some((a) => a.name.toLowerCase().includes(q))
    )
  }

  return list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime()
  })
}

export async function createNote(formData: {
  title: string
  content: string
  pinned?: boolean
  color?: NoteColor
  attachments?: NoteAttachment[]
}): Promise<Note> {
  const title = formData.title?.trim() || ''
  const content = formData.content?.trim() || ''
  const attachments = formData.attachments || []

  if (!title && !content && attachments.length === 0) {
    throw new Error('Please enter a title, note content, or attach a document before saving')
  }

  const db = await readDB()
  if (!db.notes) db.notes = []

  const now = new Date().toISOString()
  const fallbackTitle = attachments.length > 0 ? attachments[0].name : 'Untitled Note'
  const newNote: Note = {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    user_id: 'owner',
    title: title || fallbackTitle,
    content,
    pinned: Boolean(formData.pinned),
    color: formData.color || 'default',
    attachments,
    created_at: now,
    updated_at: now,
  }

  db.notes.unshift(newNote)
  await writeDB(db, ['notes'])
  return newNote
}

export async function updateNote(
  id: string,
  formData: {
    title?: string
    content?: string
    pinned?: boolean
    color?: NoteColor
    attachments?: NoteAttachment[]
  }
): Promise<Note> {
  const db = await readDB()
  if (!db.notes) db.notes = []

  const idx = db.notes.findIndex((n) => n.id === id)
  if (idx === -1) throw new Error('Note not found')

  const current = db.notes[idx]
  const nextTitle = formData.title !== undefined ? formData.title.trim() : current.title
  const nextContent = formData.content !== undefined ? formData.content : current.content
  const nextAttachments = formData.attachments !== undefined ? formData.attachments : (current.attachments || [])

  if (!nextTitle && !nextContent.trim() && nextAttachments.length === 0) {
    throw new Error('Note cannot be completely empty')
  }

  // Delete any files removed from this note
  const nextIds = new Set(nextAttachments.map((a) => a.id))
  const removedIds = (current.attachments || [])
    .map((a) => a.id)
    .filter((fileId) => !nextIds.has(fileId))

  const updated: Note = {
    ...current,
    title: nextTitle || (nextAttachments.length > 0 ? nextAttachments[0].name : 'Untitled Note'),
    content: nextContent,
    pinned: formData.pinned !== undefined ? formData.pinned : current.pinned,
    color: formData.color !== undefined ? formData.color : current.color,
    attachments: nextAttachments,
    updated_at: new Date().toISOString(),
  }

  db.notes[idx] = updated
  await writeDB(db, ['notes'])
  scheduleFileCleanup(removedIds)
  return updated
}

export async function togglePinNote(id: string): Promise<Note> {
  const db = await readDB()
  if (!db.notes) db.notes = []

  const idx = db.notes.findIndex((n) => n.id === id)
  if (idx === -1) throw new Error('Note not found')

  const updated: Note = {
    ...db.notes[idx],
    pinned: !db.notes[idx].pinned,
  }

  db.notes[idx] = updated
  await writeDB(db, ['notes'])
  return updated
}

export async function deleteNote(id: string): Promise<void> {
  const db = await readDB()
  if (!db.notes) return

  const target = db.notes.find((n) => n.id === id)
  const fileIds = (target?.attachments || []).map((a) => a.id)

  db.notes = db.notes.filter((n) => n.id !== id)
  await writeDB(db, ['notes'])
  scheduleFileCleanup(fileIds)
}
