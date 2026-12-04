'use server'

import { revalidatePath } from 'next/cache'
import { Note, NoteColor } from '@/lib/types'
import { readDB, writeDB } from '@/lib/db'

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
        n.content.toLowerCase().includes(q)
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
}): Promise<Note> {
  const title = formData.title?.trim() || ''
  const content = formData.content?.trim() || ''

  if (!title && !content) {
    throw new Error('Please enter a title or note content before saving')
  }

  const db = await readDB()
  if (!db.notes) db.notes = []

  const now = new Date().toISOString()
  const newNote: Note = {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    user_id: 'owner',
    title: title || 'Untitled Note',
    content,
    pinned: Boolean(formData.pinned),
    color: formData.color || 'default',
    created_at: now,
    updated_at: now,
  }

  db.notes.unshift(newNote)
  await writeDB(db, ['notes'])
  revalidatePath('/notes')
  return newNote
}

export async function updateNote(
  id: string,
  formData: {
    title?: string
    content?: string
    pinned?: boolean
    color?: NoteColor
  }
): Promise<Note> {
  const db = await readDB()
  if (!db.notes) db.notes = []

  const idx = db.notes.findIndex((n) => n.id === id)
  if (idx === -1) throw new Error('Note not found')

  const current = db.notes[idx]
  const nextTitle = formData.title !== undefined ? formData.title.trim() : current.title
  const nextContent = formData.content !== undefined ? formData.content : current.content

  if (!nextTitle && !nextContent.trim()) {
    throw new Error('Note cannot be completely empty')
  }

  const updated: Note = {
    ...current,
    title: nextTitle || 'Untitled Note',
    content: nextContent,
    pinned: formData.pinned !== undefined ? formData.pinned : current.pinned,
    color: formData.color !== undefined ? formData.color : current.color,
    updated_at: new Date().toISOString(),
  }

  db.notes[idx] = updated
  await writeDB(db, ['notes'])
  revalidatePath('/notes')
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
  revalidatePath('/notes')
  return updated
}

export async function deleteNote(id: string): Promise<void> {
  const db = await readDB()
  if (!db.notes) return

  db.notes = db.notes.filter((n) => n.id !== id)
  await writeDB(db, ['notes'])
  revalidatePath('/notes')
}
