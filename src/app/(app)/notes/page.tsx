'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Header from '@/components/layout/Header'
import { Note, NoteAttachment, NoteColor } from '@/lib/types'
import { relativeDate, formatDate, cn } from '@/lib/utils'
import { getNotes, createNote, updateNote, togglePinNote, deleteNote } from './actions'

const COLOR_STYLES: Record<NoteColor, { card: string; dot: string; label: string }> = {
  default: {
    card: 'bg-card border-border hover:border-border/80',
    dot: 'bg-neutral-700 border-neutral-500',
    label: 'Default',
  },
  lime: {
    card: 'bg-lime/[0.06] border-lime/35 hover:border-lime/60',
    dot: 'bg-lime border-lime',
    label: 'Lime',
  },
  blue: {
    card: 'bg-blue-950/35 border-blue-500/35 hover:border-blue-400/60',
    dot: 'bg-blue-500 border-blue-400',
    label: 'Blue',
  },
  amber: {
    card: 'bg-amber-950/35 border-amber-500/35 hover:border-amber-400/60',
    dot: 'bg-amber-500 border-amber-400',
    label: 'Amber',
  },
  purple: {
    card: 'bg-purple-950/35 border-purple-500/35 hover:border-purple-400/60',
    dot: 'bg-purple-500 border-purple-400',
    label: 'Purple',
  },
}

const COLOR_KEYS: NoteColor[] = ['default', 'lime', 'blue', 'amber', 'purple']
const MAX_FILE_BYTES = 4 * 1024 * 1024

function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getFileIcon(mimeType: string, name: string): string {
  const lower = (mimeType + ' ' + name).toLowerCase()
  if (lower.includes('pdf')) return '📕'
  if (lower.includes('image') || /\.(png|jpe?g|webp|gif|svg)$/.test(lower)) return '🖼'
  if (lower.includes('sheet') || lower.includes('excel') || /\.(xlsx?|csv)$/.test(lower)) return '📊'
  if (lower.includes('word') || /\.(docx?|rtf)$/.test(lower)) return '📘'
  return '📄'
}

function isPreviewable(mimeType: string): boolean {
  const m = (mimeType || '').toLowerCase()
  return (
    m === 'application/pdf' ||
    m === 'text/plain' ||
    m === 'image/png' ||
    m === 'image/jpeg' ||
    m === 'image/jpg' ||
    m === 'image/webp' ||
    m === 'image/gif'
  )
}

async function uploadDocumentFile(file: File): Promise<NoteAttachment> {
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty`)
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`"${file.name}" is too large (max 4 MB per document)`)
  }
  const formData = new FormData()
  formData.append('file', file)
  const res = await fetch('/api/notes/files', {
    method: 'POST',
    body: formData,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.attachment) {
    throw new Error(data.error || `Failed to upload "${file.name}"`)
  }
  return data.attachment as NoteAttachment
}

function deleteOrphanedFile(fileId: string) {
  fetch(`/api/notes/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }).catch(() => { })
}

function downloadNoteAsText(note: { title: string; content: string }) {
  const body = note.title && note.title !== 'Untitled Note'
    ? `${note.title}\n${'='.repeat(Math.min(40, note.title.length))}\n\n${note.content}`
    : note.content
  const blob = new Blob([body], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const safeTitle = (note.title || 'note')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .trim() || 'note'
  a.href = url
  a.download = `${safeTitle}.txt`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function NotesPage() {
  const [notes, setNotes] = useState<Note[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  // Search & filter
  const [search, setSearch] = useState('')
  const [filterMode, setFilterMode] = useState<'all' | 'pinned'>('all')

  // Status banner
  const [toast, setToast] = useState('')

  // Quick composer state
  const [composerOpen, setComposerOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newContent, setNewContent] = useState('')
  const [newPinned, setNewPinned] = useState(false)
  const [newColor, setNewColor] = useState<NoteColor>('default')
  const [newAttachments, setNewAttachments] = useState<NoteAttachment[]>([])
  const [uploadingNew, setUploadingNew] = useState(false)
  const [savingNew, setSavingNew] = useState(false)
  const newFileInputRef = useRef<HTMLInputElement | null>(null)

  // Edit modal state
  const [editingNote, setEditingNote] = useState<Note | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [editPinned, setEditPinned] = useState(false)
  const [editColor, setEditColor] = useState<NoteColor>('default')
  const [editAttachments, setEditAttachments] = useState<NoteAttachment[]>([])
  const [uploadingEdit, setUploadingEdit] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const editFileInputRef = useRef<HTMLInputElement | null>(null)

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3000)
  }

  const loadNotes = useCallback(async (silent = false, forceFresh = false) => {
    if (!silent) setLoading(true)
    else setRefreshing(true)
    try {
      const list = await getNotes(undefined, forceFresh)
      setNotes(list)
      if (list.length === 0 && !silent) {
        setComposerOpen(true)
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadNotes()
  }, [loadNotes])

  // Auto-sync across devices when tab is visible
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadNotes(true)
      }
    }, 45000)

    const handleFocus = () => loadNotes(true)
    window.addEventListener('focus', handleFocus)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', handleFocus)
    }
  }, [loadNotes])

  async function handleNewFilesSelected(files: FileList | null) {
    if (!files || files.length === 0) return
    setComposerOpen(true)
    setUploadingNew(true)
    try {
      const uploaded: NoteAttachment[] = []
      for (const file of Array.from(files)) {
        const att = await uploadDocumentFile(file)
        uploaded.push(att)
      }
      setNewAttachments((prev) => [...prev, ...uploaded])
      showToast(`${uploaded.length} document${uploaded.length > 1 ? 's' : ''} attached — click Save Note`)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to upload document')
    } finally {
      setUploadingNew(false)
      if (newFileInputRef.current) newFileInputRef.current.value = ''
    }
  }

  function handleRemoveNewAttachment(fileId: string) {
    setNewAttachments((prev) => prev.filter((a) => a.id !== fileId))
    deleteOrphanedFile(fileId)
  }

  function handleCancelNewComposer() {
    for (const att of newAttachments) {
      deleteOrphanedFile(att.id)
    }
    setComposerOpen(false)
    setNewTitle('')
    setNewContent('')
    setNewPinned(false)
    setNewColor('default')
    setNewAttachments([])
  }

  async function handleCreateNote(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!newTitle.trim() && !newContent.trim() && newAttachments.length === 0) {
      alert('Please write a note or attach a document to save.')
      return
    }
    setSavingNew(true)
    try {
      const created = await createNote({
        title: newTitle,
        content: newContent,
        pinned: newPinned,
        color: newColor,
        attachments: newAttachments,
      })
      setNotes((prev) => [created, ...prev].sort((a, b) => (a.pinned === b.pinned ? 0 : a.pinned ? -1 : 1)))
      setNewTitle('')
      setNewContent('')
      setNewPinned(false)
      setNewColor('default')
      setNewAttachments([])
      setComposerOpen(false)
      showToast('Note saved!')
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to save note')
    } finally {
      setSavingNew(false)
    }
  }

  function openEditModal(note: Note) {
    setEditingNote(note)
    setEditTitle(note.title)
    setEditContent(note.content)
    setEditPinned(note.pinned)
    setEditColor(note.color || 'default')
    setEditAttachments(note.attachments || [])
  }

  function closeEditModal() {
    if (editingNote) {
      // Clean up any newly uploaded files that were never saved
      const savedIds = new Set((editingNote.attachments || []).map((a) => a.id))
      for (const att of editAttachments) {
        if (!savedIds.has(att.id)) {
          deleteOrphanedFile(att.id)
        }
      }
    }
    setEditingNote(null)
  }

  async function handleEditFilesSelected(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploadingEdit(true)
    try {
      const uploaded: NoteAttachment[] = []
      for (const file of Array.from(files)) {
        const att = await uploadDocumentFile(file)
        uploaded.push(att)
      }
      setEditAttachments((prev) => [...prev, ...uploaded])
      showToast(`${uploaded.length} document${uploaded.length > 1 ? 's' : ''} ready — click Save Changes`)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to upload document')
    } finally {
      setUploadingEdit(false)
      if (editFileInputRef.current) editFileInputRef.current.value = ''
    }
  }

  function handleRemoveEditAttachment(fileId: string) {
    const savedIds = new Set((editingNote?.attachments || []).map((a) => a.id))
    setEditAttachments((prev) => prev.filter((a) => a.id !== fileId))
    // If it wasn't saved yet, delete immediately; saved ones are cleaned up on Save Changes
    if (!savedIds.has(fileId)) {
      deleteOrphanedFile(fileId)
    }
  }

  const attachmentsChanged = editingNote
    ? JSON.stringify((editingNote.attachments || []).map((a) => a.id)) !==
    JSON.stringify(editAttachments.map((a) => a.id))
    : false

  const hasEditChanges = editingNote
    ? editTitle.trim() !== editingNote.title ||
    editContent !== editingNote.content ||
    editPinned !== editingNote.pinned ||
    editColor !== (editingNote.color || 'default') ||
    attachmentsChanged
    : false

  const handleSaveEdit = useCallback(async () => {
    if (!editingNote) return
    if (!editTitle.trim() && !editContent.trim() && editAttachments.length === 0) {
      alert('Note cannot be empty.')
      return
    }
    setSavingEdit(true)
    try {
      const updated = await updateNote(editingNote.id, {
        title: editTitle,
        content: editContent,
        pinned: editPinned,
        color: editColor,
        attachments: editAttachments,
      })
      setNotes((prev) =>
        prev
          .map((n) => (n.id === updated.id ? updated : n))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
            return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
          })
      )
      setEditingNote(updated)
      setEditTitle(updated.title)
      setEditContent(updated.content)
      setEditAttachments(updated.attachments || [])
      showToast('Changes saved!')
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to save changes')
    } finally {
      setSavingEdit(false)
    }
  }, [editingNote, editTitle, editContent, editPinned, editColor, editAttachments])

  // Ctrl+S / Cmd+S shortcut in edit modal
  useEffect(() => {
    if (!editingNote) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        handleSaveEdit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editingNote, handleSaveEdit])

  async function handleTogglePin(e: React.MouseEvent, note: Note) {
    e.stopPropagation()
    const nextPinned = !note.pinned
    const optimistic = { ...note, pinned: nextPinned }
    setNotes((prev) =>
      prev
        .map((n) => (n.id === note.id ? optimistic : n))
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
          return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        })
    )
    if (editingNote?.id === note.id) {
      setEditingNote(optimistic)
      setEditPinned(nextPinned)
    }
    showToast(nextPinned ? 'Note pinned' : 'Note unpinned')

    try {
      await togglePinNote(note.id)
    } catch (err: unknown) {
      setNotes((prev) => prev.map((n) => (n.id === note.id ? note : n)))
      if (editingNote?.id === note.id) {
        setEditingNote(note)
        setEditPinned(note.pinned)
      }
      alert(err instanceof Error ? err.message : 'Failed to update pin')
    }
  }

  async function handleDelete(id: string, e?: React.MouseEvent) {
    if (e) e.stopPropagation()
    if (!confirm('Delete this note and its attached documents permanently?')) return
    const prevNotes = notes
    setNotes((prev) => prev.filter((n) => n.id !== id))
    if (editingNote?.id === id) {
      setEditingNote(null)
    }
    showToast('Note deleted')

    try {
      await deleteNote(id)
    } catch (err: unknown) {
      setNotes(prevNotes)
      alert(err instanceof Error ? err.message : 'Failed to delete note')
    }
  }

  async function handleCopy(note: Note, e: React.MouseEvent) {
    e.stopPropagation()
    const text = note.title && note.title !== 'Untitled Note'
      ? `${note.title}\n\n${note.content}`
      : note.content
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(note.id)
      setTimeout(() => setCopiedId((prev) => (prev === note.id ? null : prev)), 2000)
    } catch {
      alert('Could not copy to clipboard')
    }
  }

  // Filtered view
  const filteredNotes = notes.filter((n) => {
    if (filterMode === 'pinned' && !n.pinned) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.attachments || []).some((a) => a.name.toLowerCase().includes(q))
      )
    }
    return true
  })

  const pinnedNotes = filteredNotes.filter((n) => n.pinned)
  const otherNotes = filteredNotes.filter((n) => !n.pinned)
  const totalPinnedCount = notes.filter((n) => n.pinned).length

  return (
    <>
      <Header title="Notes" />

      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
        {/* Hidden shared file input for quick composer */}
        <input
          ref={newFileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleNewFilesSelected(e.target.files)}
        />
        {/* Hidden file input for edit modal */}
        <input
          ref={editFileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleEditFilesSelected(e.target.files)}
        />

        {/* Success toast */}
        {toast && (
          <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 px-4 py-2.5 rounded-xl bg-lime text-black font-semibold text-xs shadow-lg flex items-center gap-2">
            <span>✓</span>
            <span>{toast}</span>
          </div>
        )}

        {/* Top Composer / Take a note */}
        {!composerOpen ? (
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="flex-1 text-left px-4 py-3.5 rounded-xl bg-card border border-border hover:border-lime/50 text-muted hover:text-foreground transition-colors flex items-center justify-between gap-3"
            >
              <span className="text-sm">Write a quick note or save documents...</span>
              <span className="shrink-0 text-xs bg-lime text-black font-semibold px-3 py-1.5 rounded-lg">
                + New Note
              </span>
            </button>
            <button
              type="button"
              onClick={() => newFileInputRef.current?.click()}
              disabled={uploadingNew}
              className="px-4 py-3.5 rounded-xl bg-card border border-border hover:border-lime/50 text-sm font-medium text-foreground transition-colors flex items-center justify-center gap-2 shrink-0"
            >
              <span>📎</span>
              <span>{uploadingNew ? 'Uploading...' : 'Save Document'}</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleCreateNote}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
                e.preventDefault()
                handleCreateNote()
              }
            }}
            className={cn(
              'rounded-xl border p-4 space-y-3 transition-colors',
              COLOR_STYLES[newColor].card
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Note title..."
                autoFocus
                className="flex-1 bg-transparent text-base font-bold text-foreground placeholder:text-muted focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setNewPinned((p) => !p)}
                title={newPinned ? 'Unpin note' : 'Pin note to top'}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors',
                  newPinned
                    ? 'bg-lime/15 text-lime border-lime/40'
                    : 'bg-background/50 text-muted border-border hover:text-foreground'
                )}
              >
                {newPinned ? '📌 Pinned' : 'Pin'}
              </button>
            </div>

            <textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Write your note here... (Ctrl+S or click Save Note to save)"
              rows={4}
              className="w-full bg-background/40 border border-border/60 rounded-lg p-3 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-lime resize-y"
            />

            {/* Attached documents preview in composer */}
            {newAttachments.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-muted">
                  Attached Documents ({newAttachments.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {newAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-background/70 border border-border text-xs"
                    >
                      <span>{getFileIcon(att.mime_type, att.name)}</span>
                      <span className="max-w-[180px] truncate font-medium text-foreground">
                        {att.name}
                      </span>
                      <span className="text-[10px] text-muted">{formatFileSize(att.size)}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveNewAttachment(att.id)}
                        title="Remove document"
                        className="text-muted hover:text-red-400 px-1 font-bold"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                {/* Attach Document Button */}
                <button
                  type="button"
                  onClick={() => newFileInputRef.current?.click()}
                  disabled={uploadingNew}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-background/60 border border-border hover:border-lime/50 text-foreground transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span>📎</span>
                  <span>{uploadingNew ? 'Uploading...' : 'Attach Document'}</span>
                </button>

                {/* Color selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted">Tag:</span>
                  {COLOR_KEYS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={COLOR_STYLES[c].label}
                      onClick={() => setNewColor(c)}
                      className={cn(
                        'w-5 h-5 rounded-full border-2 transition-transform',
                        COLOR_STYLES[c].dot,
                        newColor === c ? 'scale-125 ring-2 ring-white/50' : 'opacity-70 hover:opacity-100'
                      )}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={handleCancelNewComposer}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted hover:text-foreground border border-border hover:bg-card-hover transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingNew || uploadingNew}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-lime text-black hover:bg-lime-dark transition-colors disabled:opacity-50"
                >
                  {savingNew ? 'Saving...' : 'Save Note'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Search & Filter Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes or document names..."
              className="w-full sm:max-w-xs px-3.5 py-2 rounded-lg bg-card border border-border text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-lime"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-xs text-muted hover:text-foreground px-2 py-1"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                filterMode === 'all'
                  ? 'bg-lime/15 text-lime border-lime/40'
                  : 'bg-card text-muted border-border hover:text-foreground'
              )}
            >
              All ({notes.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('pinned')}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                filterMode === 'pinned'
                  ? 'bg-lime/15 text-lime border-lime/40'
                  : 'bg-card text-muted border-border hover:text-foreground'
              )}
            >
              Pinned ({totalPinnedCount})
            </button>
            <button
              type="button"
              onClick={() => loadNotes(true, true)}
              disabled={refreshing}
              title="Refresh notes"
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-card border border-border text-muted hover:text-foreground transition-colors disabled:opacity-50"
            >
              {refreshing ? 'Syncing...' : '↻ Refresh'}
            </button>
          </div>
        </div>

        {/* Notes Content */}
        {loading ? (
          <div className="py-12 text-center text-muted text-sm">Loading notes...</div>
        ) : filteredNotes.length === 0 ? (
          <div className="py-12 px-4 text-center bg-card border border-border rounded-xl space-y-2">
            <p className="text-sm font-medium text-foreground">
              {notes.length === 0 ? 'No saved notes yet' : 'No matching notes found'}
            </p>
            <p className="text-xs text-muted">
              {notes.length === 0
                ? 'Write a note or attach documents above and click "Save Note" to keep them safe.'
                : 'Try clearing your search or switching back to All notes.'}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Pinned section */}
            {pinnedNotes.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-lime flex items-center gap-1.5">
                  <span>📌 Pinned</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {pinnedNotes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      copied={copiedId === note.id}
                      onOpen={() => openEditModal(note)}
                      onTogglePin={(e) => handleTogglePin(e, note)}
                      onCopy={(e) => handleCopy(note, e)}
                      onDelete={(e) => handleDelete(note.id, e)}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Other / All notes section */}
            {otherNotes.length > 0 && (
              <section className="space-y-2.5">
                {pinnedNotes.length > 0 && (
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Notes
                  </h2>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {otherNotes.map((note) => (
                    <NoteCard
                      key={note.id}
                      note={note}
                      copied={copiedId === note.id}
                      onOpen={() => openEditModal(note)}
                      onTogglePin={(e) => handleTogglePin(e, note)}
                      onCopy={(e) => handleCopy(note, e)}
                      onDelete={(e) => handleDelete(note.id, e)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Edit Note Modal */}
      {editingNote && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeEditModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'w-full max-w-2xl rounded-2xl border p-4 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col overflow-y-auto',
              COLOR_STYLES[editColor].card,
              'bg-neutral-950'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Note title..."
                  className="w-full bg-transparent text-lg font-bold text-foreground placeholder:text-muted focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {hasEditChanges ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                    Unsaved
                  </span>
                ) : (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-lime/15 text-lime border border-lime/30">
                    Saved
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setEditPinned((p) => !p)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors',
                    editPinned
                      ? 'bg-lime/15 text-lime border-lime/40'
                      : 'bg-card text-muted border-border hover:text-foreground'
                  )}
                >
                  {editPinned ? '📌 Pinned' : 'Pin'}
                </button>
              </div>
            </div>

            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              placeholder="Write your note..."
              rows={8}
              className="w-full min-h-[180px] bg-background/50 border border-border rounded-xl p-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-lime resize-y leading-relaxed"
            />

            {/* Documents section inside Edit Modal */}
            <div className="space-y-2 rounded-xl border border-border/70 bg-background/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <span>📎 Saved Documents</span>
                  <span className="text-muted font-normal">({editAttachments.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => editFileInputRef.current?.click()}
                  disabled={uploadingEdit}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-card border border-border hover:border-lime/50 text-foreground transition-colors disabled:opacity-50"
                >
                  {uploadingEdit ? 'Uploading...' : '+ Add Document'}
                </button>
              </div>

              {editAttachments.length === 0 ? (
                <p className="text-[11px] text-muted">
                  No documents attached yet. Add PDFs, images, receipts, or Word/Excel files (max 4 MB each).
                </p>
              ) : (
                <div className="space-y-1.5">
                  {editAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-card border border-border text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0">{getFileIcon(att.mime_type, att.name)}</span>
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate">{att.name}</p>
                          <p className="text-[10px] text-muted">{formatFileSize(att.size)}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isPreviewable(att.mime_type) && (
                          <a
                            href={`/api/notes/files/${att.id}?inline=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 rounded-md border border-border text-[11px] text-muted hover:text-foreground hover:bg-card-hover transition-colors"
                          >
                            View
                          </a>
                        )}
                        <a
                          href={`/api/notes/files/${att.id}`}
                          download={att.name}
                          className="px-2.5 py-1 rounded-md bg-lime/15 text-lime border border-lime/30 hover:bg-lime hover:text-black font-semibold text-[11px] transition-colors"
                        >
                          ↓ Download
                        </a>
                        <button
                          type="button"
                          onClick={() => handleRemoveEditAttachment(att.id)}
                          title="Remove document"
                          className="px-1.5 py-1 rounded-md text-muted hover:text-red-400 hover:bg-red-950/40 transition-colors font-bold"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
              <div className="flex items-center gap-2">
                <span>Tag:</span>
                {COLOR_KEYS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={COLOR_STYLES[c].label}
                    onClick={() => setEditColor(c)}
                    className={cn(
                      'w-5 h-5 rounded-full border-2 transition-transform',
                      COLOR_STYLES[c].dot,
                      editColor === c ? 'scale-125 ring-2 ring-white/50' : 'opacity-70 hover:opacity-100'
                    )}
                  />
                ))}
              </div>
              <span>Last updated: {formatDate(editingNote.updated_at)}</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => handleDelete(editingNote.id)}
                className="px-3 py-2 rounded-lg text-xs font-medium text-red-400 hover:bg-red-950/60 border border-red-900/50 transition-colors"
              >
                Delete
              </button>

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => downloadNoteAsText({ title: editTitle, content: editContent })}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-muted hover:text-foreground border border-border hover:bg-card-hover transition-colors"
                >
                  ↓ .txt
                </button>
                <button
                  type="button"
                  onClick={(e) => handleCopy({ ...editingNote, title: editTitle, content: editContent }, e)}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-muted hover:text-foreground border border-border hover:bg-card-hover transition-colors"
                >
                  {copiedId === editingNote.id ? '✓ Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={closeEditModal}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-muted hover:text-foreground border border-border hover:bg-card-hover transition-colors"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={savingEdit || uploadingEdit}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-lime text-black hover:bg-lime-dark transition-colors disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function NoteCard({
  note,
  copied,
  onOpen,
  onTogglePin,
  onCopy,
  onDelete,
}: {
  note: Note
  copied: boolean
  onOpen: () => void
  onTogglePin: (e: React.MouseEvent) => void
  onCopy: (e: React.MouseEvent) => void
  onDelete: (e: React.MouseEvent) => void
}) {
  const colorStyle = COLOR_STYLES[note.color || 'default'] || COLOR_STYLES.default
  const attachments = note.attachments || []

  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
      className={cn(
        'group rounded-xl border p-4 flex flex-col justify-between gap-3 cursor-pointer transition-all min-h-[150px] text-left',
        colorStyle.card
      )}
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold text-sm text-foreground line-clamp-1">{note.title}</h3>
          <button
            type="button"
            onClick={onTogglePin}
            title={note.pinned ? 'Unpin' : 'Pin'}
            className={cn(
              'shrink-0 text-xs px-1.5 py-0.5 rounded transition-colors',
              note.pinned
                ? 'text-lime bg-lime/15'
                : 'text-muted opacity-60 group-hover:opacity-100 hover:text-foreground'
            )}
          >
            {note.pinned ? '📌' : 'Pin'}
          </button>
        </div>

        {note.content ? (
          <p className="text-xs text-foreground/85 whitespace-pre-wrap line-clamp-5 leading-relaxed break-words">
            {note.content}
          </p>
        ) : attachments.length === 0 ? (
          <p className="text-xs text-muted italic">Empty note</p>
        ) : null}

        {/* Attached Documents List with direct Download */}
        {attachments.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {attachments.slice(0, 3).map((att) => (
              <div
                key={att.id}
                onClick={(e) => e.stopPropagation()}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-background/60 border border-border/80 text-[11px]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="shrink-0">{getFileIcon(att.mime_type, att.name)}</span>
                  <span className="truncate font-medium text-foreground">{att.name}</span>
                  <span className="shrink-0 text-[10px] text-muted">
                    ({formatFileSize(att.size)})
                  </span>
                </div>
                <a
                  href={`/api/notes/files/${att.id}`}
                  download={att.name}
                  className="shrink-0 px-2 py-0.5 rounded bg-lime/15 text-lime hover:bg-lime hover:text-black font-semibold transition-colors"
                >
                  ↓ Download
                </a>
              </div>
            ))}
            {attachments.length > 3 && (
              <p className="text-[10px] text-muted pl-1">
                +{attachments.length - 3} more document{attachments.length - 3 > 1 ? 's' : ''} (click to open)
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50 text-[11px] text-muted">
        <span>Updated {relativeDate(note.updated_at || note.created_at)}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCopy}
            className="px-2 py-0.5 rounded hover:bg-card-hover hover:text-foreground transition-colors"
          >
            {copied ? '✓ Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="px-2 py-0.5 rounded hover:bg-red-950/60 hover:text-red-400 transition-colors"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}
