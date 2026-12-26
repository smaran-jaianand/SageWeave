import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AlarmClock, AppWindow, ArrowDown, ArrowLeft, ArrowUp, Bot, BrainCircuit, Check, ChevronDown, ChevronLeft, ChevronRight, CirclePause, Clock, Download, Eye, FileText, Folder, FolderOpen, FolderPlus, Layers3, LayoutDashboard, Loader2, PanelBottom, PanelLeft, PanelRight, PanelTop, PenLine, Pencil, Play, Plus, Redo2, RotateCcw, Save as SaveIcon, Send, StickyNote, Timer, Trash2, Undo2, Upload, Video, X } from 'lucide-react'
import { SageWeaveLogo } from '@/components/ui/SageWeaveLogo'
import { ResizableBottomPanel, ResizableSidebar } from '@/components/ui/ResizablePanel'
import { useResize } from '@/hooks/useResize'
import { getChatSettings, resolveChatProvider } from '@/services/chat/providerSettings'
import { addLearningTranscript, addLearningVideo, chatLearningTopic, createLearningTopic, deleteFlashcard, deleteKanbanCard, deleteLearningNote, deleteLearningSource, deleteLearningStroke, flashcardExportUrl, Flashcard, getLearningSourceContent, getLearningTopic, IslandLayout, KanbanCard, LearningNote, LearningSource, LearningStroke, LearningTopic, LearningTopicSummary, listLearningTopics, reviewFlashcard, saveFlashcard, saveKanbanCard, saveLearningLayout, saveLearningNote, saveLearningStroke, updateLearningProgress, updateLearningTopic, uploadLearningSource, learningSourceAssetUrl } from '@/services/self-learning/client'

const DEFAULT_LAYOUT: Record<string, IslandLayout> = {
  video: { order: 0, span: 6, collapsed: true, locked: true, height: 600, dock: 'closed' },
  notes: { order: 1, span: 6, collapsed: true, locked: true, height: 600, dock: 'closed' },
  sources: { order: 0, span: 12, collapsed: false, locked: true, height: 600 },
  notebook: { order: 1, span: 6, collapsed: false, locked: true, height: 580 },
  assistant: { order: 2, span: 6, collapsed: false, locked: true, height: 580 },
  drawing: { order: 3, span: 12, collapsed: false, locked: true, height: 620 },
  tools: { order: 4, span: 6, collapsed: false, locked: true, height: 560 },
  flashcards: { order: 5, span: 6, collapsed: false, locked: true, height: 560 },
  kanban: { order: 6, span: 12, collapsed: false, locked: true, height: 580 },
}
const COLUMNS = [['backlog', 'Backlog'], ['next', 'Next'], ['in_progress', 'In progress'], ['review', 'Review'], ['done', 'Done']] as const
const ZONES = [['Asia/Kolkata', 'India · IST'], ['Europe/London', 'London'], ['America/New_York', 'New York'], ['America/Los_Angeles', 'Los Angeles'], ['Asia/Tokyo', 'Tokyo']] as const
const cx = (...v: Array<string | false | undefined>) => v.filter(Boolean).join(' ')
const clock = (n: number) => { const s = Math.max(0, Math.floor(n)); const h = Math.floor(s / 3600); return (h ? String(h).padStart(2, '0') + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') }
const dayKey = (d: Date) => String(d.getFullYear()) + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const kind = (f: File): 'document' | 'transcript' => /\.(srt|vtt)$/i.test(f.name) ? 'transcript' : 'document'

interface DrawingLayer {
  id: string
  points: { x: number; y: number }[]
  color: string
  width: number
}

interface SavedDrawing {
  id: string
  strokes: LearningStroke[]
  createdAt: number
}

function drawingDocuments(strokes: LearningStroke[]): SavedDrawing[] {
  const groups = new Map<string, LearningStroke[]>()
  for (const stroke of strokes.filter((item) => !item.source_id && (item.surface === 'whiteboard' || item.surface.startsWith('drawing:')))) {
    const id = stroke.surface.startsWith('drawing:') ? stroke.surface.slice('drawing:'.length) : 'legacy-whiteboard'
    groups.set(id, [...(groups.get(id) || []), stroke])
  }
  return [...groups.entries()].map(([id, items]) => ({
    id,
    strokes: items.sort((a, b) => {
      const layerA = Number(a.locator?.replace('layer:', '')) || 0
      const layerB = Number(b.locator?.replace('layer:', '')) || 0
      return layerA - layerB || a.created_at - b.created_at
    }),
    createdAt: Math.max(...items.map((item) => item.created_at)),
  })).sort((a, b) => b.createdAt - a.createdAt)
}


function DrawingPreview({ strokes, small = false }: { strokes: Array<Pick<LearningStroke, 'points' | 'color' | 'width'>>; small?: boolean }) {
  return <svg viewBox="0 0 640 360" className={cx('w-full border border-ink/20 bg-[#fffdf7]', small ? 'h-28' : 'min-h-52')} preserveAspectRatio="xMidYMid meet">
    {strokes.map((stroke, index) => <polyline key={index} points={stroke.points.map((point) => String(Math.round(point.x * 640)) + ',' + String(Math.round(point.y * 360))).join(' ')} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>
}

function Drawing({ strokes, saveDrawing, removeDrawing, embedDrawing }: { strokes: LearningStroke[]; saveDrawing: (layers: DrawingLayer[]) => Promise<boolean>; removeDrawing: (strokes: LearningStroke[]) => Promise<boolean>; embedDrawing: (drawingId: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointerPoints = useRef<{ x: number; y: number }[]>([])
  const [layers, setLayers] = useState<DrawingLayer[]>([])
  const [redoLayers, setRedoLayers] = useState<DrawingLayer[]>([])
  const [draft, setDraft] = useState<{ x: number; y: number }[]>([])
  const [drawing, setDrawing] = useState(false)
  const [color, setColor] = useState('#0055FF')
  const [width, setWidth] = useState(3)
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const documents = useMemo(() => drawingDocuments(strokes), [strokes])

  const renderCanvas = useCallback(() => {
    const current = canvas.current
    if (!current) return
    const bounds = current.getBoundingClientRect()
    const ratio = devicePixelRatio || 1
    current.width = bounds.width * ratio
    current.height = bounds.height * ratio
    const context = current.getContext('2d')
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, bounds.width, bounds.height)
    const line = (points: { x: number; y: number }[], strokeColor: string, strokeWidth: number) => {
      if (!points.length) return
      context.beginPath()
      context.strokeStyle = strokeColor
      context.lineWidth = strokeWidth
      context.lineCap = 'round'
      context.lineJoin = 'round'
      points.forEach((point, index) => index ? context.lineTo(point.x * bounds.width, point.y * bounds.height) : context.moveTo(point.x * bounds.width, point.y * bounds.height))
      context.stroke()
    }
    layers.forEach((layer) => line(layer.points, layer.color, layer.width))
    line(draft, color, width)
  }, [color, draft, layers, width])

  useLayoutEffect(() => {
    renderCanvas()
    const observer = new ResizeObserver(renderCanvas)
    if (canvas.current) observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [renderCanvas])

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }
  }
  const finishStroke = () => {
    if (!drawing) return
    const points = pointerPoints.current
    pointerPoints.current = []
    setDrawing(false)
    setDraft([])
    if (points.length < 2) return
    const layer: DrawingLayer = { id: crypto.randomUUID(), points, color, width }
    setLayers((current) => [...current, layer])
    setSelectedLayer(layer.id)
    setRedoLayers([])
  }
  const undo = () => setLayers((current) => {
    if (!current.length) return current
    const removed = current[current.length - 1]
    setRedoLayers((redo) => [...redo, removed])
    setSelectedLayer(current[current.length - 2]?.id || null)
    return current.slice(0, -1)
  })
  const redo = () => setRedoLayers((current) => {
    if (!current.length) return current
    const restored = current[current.length - 1]
    setLayers((items) => [...items, restored])
    setSelectedLayer(restored.id)
    return current.slice(0, -1)
  })
  const reset = () => {
    if (!layers.length || window.confirm('Clear every stroke from the current canvas? This cannot be undone after reset.')) {
      setLayers([])
      setRedoLayers([])
      setSelectedLayer(null)
      setDraft([])
    }
  }
  const save = async () => {
    if (!layers.length || saving) return
    setSaving(true)
    const saved = await saveDrawing(layers)
    setSaving(false)
    if (saved) {
      setLayers([])
      setRedoLayers([])
      setSelectedLayer(null)
    }
  }
  const moveLayer = (id: string, delta: number) => setLayers((current) => {
    const from = current.findIndex((layer) => layer.id === id)
    const to = Math.max(0, Math.min(current.length - 1, from + delta))
    if (from < 0 || from === to) return current
    const next = [...current]
    const [layer] = next.splice(from, 1)
    next.splice(to, 0, layer)
    return next
  })
  const removeLayer = (id: string) => setLayers((current) => current.filter((layer) => layer.id !== id))

  return <div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/20 bg-paper p-2">
      <div className="flex items-center gap-2"><input type="color" aria-label="Pen color" value={color} onChange={(event) => setColor(event.target.value)} /><input type="range" aria-label="Pen size" min="1" max="12" value={width} onChange={(event) => setWidth(Number(event.target.value))} /><span className="font-mono text-[8px] text-ink-muted">{width}px</span></div>
      <div className="flex flex-wrap gap-1"><button disabled={!layers.length} onClick={undo} className="btn btn-outline px-2 py-1 text-[8px] disabled:opacity-35"><Undo2 size={11} />Undo</button><button disabled={!redoLayers.length} onClick={redo} className="btn btn-outline px-2 py-1 text-[8px] disabled:opacity-35"><Redo2 size={11} />Redo</button><button disabled={!layers.length} onClick={reset} className="btn btn-outline px-2 py-1 text-[8px] disabled:opacity-35"><RotateCcw size={11} />Reset</button><button disabled={!layers.length || saving} onClick={() => void save()} className="btn btn-yellow px-2 py-1 text-[8px] disabled:opacity-35">{saving ? <Loader2 size={11} className="animate-spin" /> : <SaveIcon size={11} />}Save drawing</button></div>
    </div>
    <div className="grid min-h-[430px] grid-cols-1 lg:grid-cols-[1fr_210px]">
      <canvas ref={canvas} className="h-[430px] w-full touch-none bg-[#fffdf7]" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); pointerPoints.current = [point(event)]; setDraft(pointerPoints.current); setDrawing(true) }} onPointerMove={(event) => { if (drawing) { pointerPoints.current = [...pointerPoints.current, point(event)]; setDraft(pointerPoints.current) } }} onPointerUp={finishStroke} onPointerCancel={finishStroke} />
      <aside className="border-t border-ink/20 bg-paper lg:border-l lg:border-t-0"><header className="flex items-center justify-between border-b border-ink/20 px-3 py-2"><span className="flex items-center gap-2 font-mono text-[9px] font-bold uppercase tracking-widest"><Layers3 size={12} />Layers</span><span className="font-mono text-[8px] text-ink-muted">{layers.length} strokes</span></header><div className="max-h-[388px] overflow-y-auto p-2">{layers.length ? layers.slice().reverse().map((layer) => { const index = layers.findIndex((item) => item.id === layer.id); return <div key={layer.id} onClick={() => setSelectedLayer(layer.id)} className={cx('mb-1 flex items-center gap-2 border p-2', selectedLayer === layer.id ? 'border-ink bg-paper-bright' : 'border-ink/20')}><span className="h-3 w-3 rounded-full border border-ink/20" style={{ backgroundColor: layer.color }} /><button className="min-w-0 flex-1 truncate text-left font-mono text-[9px]">Stroke {index + 1}</button><button disabled={index === layers.length - 1} title="Move layer up" onClick={(event) => { event.stopPropagation(); moveLayer(layer.id, 1) }}><ArrowUp size={11} /></button><button disabled={index === 0} title="Move layer down" onClick={(event) => { event.stopPropagation(); moveLayer(layer.id, -1) }}><ArrowDown size={11} /></button><button title="Delete layer" onClick={(event) => { event.stopPropagation(); removeLayer(layer.id) }} className="text-accent-red"><Trash2 size={11} /></button></div> }) : <p className="p-3 text-xs text-ink-dim">Each completed stroke becomes a layer in this drawing.</p>}</div></aside>
    </div>
    <section className="border-t border-ink/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted">Saved drawings · {documents.length}</p><span className="font-mono text-[8px] text-ink-muted">Each card is one complete multi-layer drawing.</span></div>{documents.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{documents.map((document) => <article key={document.id} className="border border-ink bg-paper-bright p-2"><DrawingPreview strokes={document.strokes} small /><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-[8px] text-ink-muted">{document.strokes.length} layers · {new Date(document.createdAt).toLocaleString()}</span><div className="flex gap-1"><button onClick={() => embedDrawing(document.id)} className="btn btn-outline px-2 py-1 text-[8px]">Embed in note</button><button title="Delete drawing" aria-label="Delete drawing" onClick={() => window.confirm('Delete this complete drawing?') && void removeDrawing(document.strokes)} className="btn btn-outline px-2 py-1 text-accent-red"><Trash2 size={11} /></button></div></div></article>)}</div> : <p className="mt-3 text-xs text-ink-dim">Save the current canvas to create a drawing.</p>}</section>
  </div>
}

function Markdown({ text }: { text: string }) {
  const drawing = (id: string) => (window as Window & { sageWeaveDrawings?: Map<string, LearningStroke[]> }).sageWeaveDrawings?.get(id)
  return <article className="p-4 text-sm leading-7">{text.split('\n').map((line, i) => { const marker = /^\[\[drawing:([^\]]+)\]\]$/.exec(line.trim()); if (marker) { const drawingStrokes = drawing(marker[1]); return drawingStrokes?.length ? <figure key={i} className="my-3 max-w-2xl"><DrawingPreview strokes={drawingStrokes} /><figcaption className="mt-1 font-mono text-[9px] text-ink-muted">Embedded drawing · {drawingStrokes.length} layers</figcaption></figure> : <p key={i} className="font-mono text-xs text-ink-muted">Embedded drawing is unavailable.</p> } const h = /^(#{1,3})\s+(.+)$/.exec(line); if (h) { const Tag = h[1].length === 1 ? 'h1' : h[1].length === 2 ? 'h2' : 'h3'; return <Tag key={i} className={cx('font-heading font-bold', Tag === 'h1' ? 'text-2xl' : Tag === 'h2' ? 'text-xl' : 'text-base')}>{h[2]}</Tag> } if (/^[-*]\s+\[[ xX]\]/.test(line)) return <p key={i}><input type="checkbox" checked={/\[[xX]\]/.test(line)} readOnly className="mr-2" />{line.replace(/^[-*]\s+\[[ xX]\]\s*/, '')}</p>; if (/^[-*]\s+/.test(line)) return <p key={i}>• {line.replace(/^[-*]\s+/, '')}</p>; if (line.startsWith('> ')) return <blockquote key={i} className="border-l-2 border-accent-blue pl-3 text-ink-dim">{line.slice(2)}</blockquote>; return line ? <p key={i}>{line}</p> : <div key={i} className="h-3" /> })}</article>
}

function Notebook({ notes, save, remove, embeddedDrawingId, onEmbedded }: { notes: LearningNote[]; save: (note: Partial<LearningNote>) => Promise<LearningNote | undefined>; remove: (note: LearningNote) => Promise<boolean>; embeddedDrawingId?: string | null; onEmbedded?: () => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [read, setRead] = useState(false)
  const [treeCollapsed, setTreeCollapsed] = useState(false)
  const [openFolders, setOpenFolders] = useState(new Set<string>())
  const [draft, setDraft] = useState<Partial<LearningNote>>({ title: '', content: '', parent_id: null })
  const selected = notes.find((note) => note.id === selectedId) || null

  useEffect(() => {
    if (selected) return
    const first = notes.find((note) => !note.is_folder) || notes[0]
    if (first) { setSelectedId(first.id); setDraft(first) }
  }, [notes, selected])
  useEffect(() => { if (selected) setDraft(selected) }, [selected?.id, selected?.updated_at])
  useEffect(() => {
    if (!embeddedDrawingId || !selected || selected.is_folder) return
    setDraft((current) => ({ ...current, content: String(current.content || '').trimEnd() + '\n\n[[drawing:' + embeddedDrawingId + ']]\n' }))
    setRead(true)
    onEmbedded?.()
  }, [embeddedDrawingId, onEmbedded, selected?.id, selected?.is_folder])
  useEffect(() => {
    const embed = (event: Event) => {
      const drawingId = (event as CustomEvent<string>).detail
      if (!drawingId || selected?.is_folder) return
      setDraft((current) => ({ ...current, content: String(current.content || '').trimEnd() + '\n\n[[drawing:' + drawingId + ']]\n' }))
      setRead(true)
    }
    window.addEventListener('sageweave:embed-drawing', embed)
    return () => window.removeEventListener('sageweave:embed-drawing', embed)
  }, [selected?.is_folder])

  const children = (parent: string | null) => notes.filter((note) => (note.parent_id || null) === parent).sort((a, b) => Number(Boolean(b.is_folder)) - Number(Boolean(a.is_folder)) || a.title.localeCompare(b.title))
  const descendantIds = (folderId: string) => {
    const descendants = new Set<string>()
    const visit = (parent: string) => children(parent).forEach((child) => { descendants.add(child.id); if (child.is_folder) visit(child.id) })
    visit(folderId)
    return descendants
  }
  const choose = (note: LearningNote) => {
    setSelectedId(note.id)
    setDraft(note)
    if (note.is_folder) setOpenFolders((current) => { const next = new Set(current); next.has(note.id) ? next.delete(note.id) : next.add(note.id); return next })
  }
  const currentFolder = selected?.is_folder ? selected.id : selected?.parent_id || null
  const add = async (folder: boolean, parentId: string | null = currentFolder) => {
    const title = window.prompt(folder ? 'Folder name' : 'Note name', folder ? 'New folder' : 'Untitled note')?.trim()
    if (!title) return
    const note = await save({ title, content: '', parent_id: parentId, is_folder: folder })
    if (!note) return
    setSelectedId(note.id)
    setDraft(note)
    if (parentId) setOpenFolders((current) => new Set(current).add(parentId))
    if (folder) setOpenFolders((current) => new Set(current).add(note.id))
  }
  const rename = async (note: LearningNote) => {
    const title = window.prompt(note.is_folder ? 'Rename folder' : 'Rename note', note.title)?.trim()
    if (!title || title === note.title) return
    const updated = await save({ ...note, title })
    if (updated && selectedId === note.id) setDraft(updated)
  }
  const deleteItem = async (note: LearningNote) => {
    const descendants = note.is_folder ? descendantIds(note.id).size : 0
    const message = note.is_folder ? 'Delete “' + note.title + '” and its ' + descendants + ' nested item' + (descendants === 1 ? '' : 's') + '?' : 'Delete “' + note.title + '”?'
    if (!window.confirm(message)) return
    if (await remove(note)) {
      if (selectedId === note.id || (note.is_folder && descendantIds(note.id).has(selectedId || ''))) setSelectedId(null)
    }
  }
  const move = async (note: LearningNote, parentId: string | null) => {
    const updated = await save({ ...note, parent_id: parentId })
    if (updated && selectedId === note.id) setDraft(updated)
    if (parentId) setOpenFolders((current) => new Set(current).add(parentId))
  }
  const availableFolders = (note: LearningNote) => {
    const excluded = note.is_folder ? descendantIds(note.id) : new Set<string>()
    excluded.add(note.id)
    return notes.filter((item) => item.is_folder && !excluded.has(item.id))
  }
  const tree = (parent: string | null, depth = 0): ReactNode => children(parent).map((note) => <div key={note.id}>
    <div className={cx('group flex items-center border-y border-transparent hover:border-ink/20 hover:bg-paper-dim', selectedId === note.id && 'border-ink/20 bg-paper-muted')}>
      <button onClick={() => choose(note)} style={{ paddingLeft: 7 + depth * 12 }} className="flex min-w-0 flex-1 items-center gap-1 py-1.5 text-left font-mono text-[10px]">{note.is_folder ? openFolders.has(note.id) ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : <span className="w-3" />}{note.is_folder ? <Folder size={12} className="shrink-0 text-accent-yellow" /> : <FileText size={12} className="shrink-0" />}<span className="truncate">{note.title}</span></button>
      <div className="mr-1 flex shrink-0 opacity-35 group-hover:opacity-100"><button aria-label={'Rename ' + note.title} title="Rename" onClick={() => void rename(note)} className="p-1 hover:bg-paper-bright"><Pencil size={10} /></button><button aria-label={'Delete ' + note.title} title="Delete" onClick={() => void deleteItem(note)} className="p-1 text-accent-red hover:bg-paper-bright"><Trash2 size={10} /></button></div>
    </div>
    {note.is_folder && openFolders.has(note.id) && tree(note.id, depth + 1)}
  </div>)

  return <div className="grid min-h-[540px]" style={{ gridTemplateColumns: treeCollapsed ? '38px minmax(0, 1fr)' : '220px minmax(0, 1fr)' }}>
    <aside className="min-w-0 border-r border-ink/20 bg-paper"><div className="flex min-h-10 items-center justify-between border-b border-ink/20 p-2">{!treeCollapsed && <><span className="font-mono text-[9px] font-bold uppercase text-ink-muted">Files</span><span className="flex gap-1"><button title="New note in current folder" onClick={() => void add(false)}><Plus size={14} /></button><button title="New folder in current folder" onClick={() => void add(true)}><FolderPlus size={14} /></button></span></>}<button aria-label={treeCollapsed ? 'Expand file tree' : 'Collapse file tree'} title={treeCollapsed ? 'Expand file tree' : 'Collapse file tree'} onClick={() => setTreeCollapsed((collapsed) => !collapsed)} className={cx('p-1', treeCollapsed && 'mx-auto')}>{treeCollapsed ? <PanelRight size={14} /> : <PanelLeft size={14} />}</button></div>{!treeCollapsed && <><div className="border-b border-ink/10 px-2 py-1 font-mono text-[8px] text-ink-muted">{currentFolder ? 'Creating inside selected folder' : 'Root folder'}</div><div className="max-h-[490px] overflow-y-auto py-1">{tree(null)}{!notes.length && <p className="p-3 text-xs text-ink-dim">Create your first note or folder.</p>}</div></>}</aside>
    <div className="flex min-h-[540px] min-w-0 flex-col">{selected?.is_folder ? <div className="flex flex-1 flex-col"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/20 p-3"><div><p className="font-heading font-bold">{selected.title}</p><p className="font-mono text-[8px] text-ink-muted">{children(selected.id).length} items</p></div><div className="flex flex-wrap gap-1"><select aria-label="Move folder" title="Move folder" value={selected.parent_id || ''} onChange={(event) => void move(selected, event.target.value || null)} className="max-w-32 border border-ink bg-paper-bright px-1 py-1 font-mono text-[8px]"><option value="">Root</option>{availableFolders(selected).map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}</select><button onClick={() => void add(false, selected.id)} className="btn btn-outline px-2 py-1 text-[8px]"><Plus size={11} />Note</button><button onClick={() => void add(true, selected.id)} className="btn btn-outline px-2 py-1 text-[8px]"><FolderPlus size={11} />Folder</button><button onClick={() => void rename(selected)} className="btn btn-outline px-2 py-1 text-[8px]"><Pencil size={11} />Rename</button></div></div><div className="grid flex-1 place-items-center text-center"><div><Folder size={30} className="mx-auto text-accent-yellow" /><p className="mt-2 text-sm">This folder can contain nested notes and folders.</p></div></div></div> : selected ? <><div className="flex flex-wrap items-center gap-2 border-b border-ink/20 p-3"><input value={draft.title || ''} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className="min-w-36 flex-1 border-b border-ink bg-transparent font-heading font-bold outline-none" placeholder="Untitled note" /><select aria-label="Move note to folder" title="Move note to folder" value={draft.parent_id || ''} onChange={(event) => void move(selected, event.target.value || null)} className="max-w-36 border border-ink bg-paper-bright px-1 py-1 font-mono text-[8px]"><option value="">Root</option>{availableFolders(selected).map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}</select><button onClick={() => setRead(false)} className={cx('btn px-2 py-1 text-[9px]', !read && 'btn-primary')}><Pencil size={11} />Edit</button><button onClick={() => setRead(true)} className={cx('btn px-2 py-1 text-[9px]', read && 'btn-primary')}><Eye size={11} />Read</button><button onClick={() => void save({ ...draft, is_folder: false }).then((note) => note && setSelectedId(note.id))} className="btn btn-yellow px-2 py-1 text-[9px]"><SaveIcon size={11} />Save</button><button aria-label={'Delete ' + selected.title} onClick={() => void deleteItem(selected)} className="p-1 text-accent-red"><Trash2 size={13} /></button></div>{read ? <div className="min-h-0 flex-1 overflow-y-auto bg-[#fffdf7]"><Markdown text={String(draft.content || '')} /></div> : <textarea value={draft.content || ''} onChange={(event) => setDraft({ ...draft, content: event.target.value })} className="min-h-0 flex-1 resize-none bg-[#fffdf7] p-4 font-mono text-xs leading-6 outline-none" placeholder="# Markdown note&#10;&#10;Embedded drawings render in Read view." />}</> : <div className="grid flex-1 place-items-center text-center text-ink-dim"><div><FileText size={28} className="mx-auto" /><p className="mt-2 text-sm">Select a note, or create one from the file tree.</p></div></div>}</div>
  </div>
}

function Tools({ days }: { days: { date: string; count: number }[] }) {
  const [timer, setTimer] = useState(1500); const [base, setBase] = useState(1500); const [run, setRun] = useState(false); const [stopwatch, setStopwatch] = useState(0); const [watch, setWatch] = useState(false); const [alarm, setAlarm] = useState(''); const [zone, setZone] = useState('Asia/Kolkata'); const [now, setNow] = useState(new Date()); const [notice, setNotice] = useState('')
  useEffect(() => { const tick = window.setInterval(() => { const d = new Date(); setNow(d); if (run) setTimer((n) => { if (n <= 1) { setRun(false); setNotice('Pomodoro finished.'); return 0 } return n - 1 }); if (watch) setStopwatch((n) => n + 1); if (alarm && d.toTimeString().slice(0, 5) === alarm) setNotice('Alarm ' + alarm + ' is ringing.') }, 1000); return () => clearInterval(tick) }, [alarm, run, watch])
  const counts = new Map(days.map((v) => [v.date, Number(v.count)])); const heat = Array.from({ length: 84 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 83 + i); return { date: dayKey(d), count: counts.get(dayKey(d)) || 0 } }); const shade = (n: number) => n ? n < 3 ? '#bfd6ff' : n < 6 ? '#6e9dff' : '#255dff' : '#e7e3d8'
  return <div className="space-y-4 p-4"><div className="grid gap-3 sm:grid-cols-2"><section className="border border-ink p-3"><p className="font-mono text-[9px] uppercase text-ink-muted"><Timer size={12} className="mr-1 inline" />Focus timer</p><p className="mt-2 font-heading text-4xl font-bold">{clock(timer)}</p><div className="mt-2 flex gap-1">{[[1500, '25 + 5'], [300, 'Break 5'], [900, 'Break 15']].map(([s, label]) => <button key={String(label)} onClick={() => { setBase(Number(s)); setTimer(Number(s)); setRun(false) }} className={cx('btn px-2 py-1 text-[9px]', base === s && 'btn-yellow')}>{label}</button>)}</div><div className="mt-2 flex gap-2"><button onClick={() => setRun(!run)} className="btn btn-primary px-2 py-1 text-[9px]">{run ? <CirclePause size={11} /> : <Play size={11} />}{run ? 'Pause' : 'Start'}</button><button onClick={() => setTimer(base)} className="btn btn-outline px-2 py-1 text-[9px]"><RotateCcw size={11} />Reset</button></div></section><section className="border border-ink p-3"><p className="font-mono text-[9px] uppercase text-ink-muted"><Clock size={12} className="mr-1 inline" />Stopwatch</p><p className="mt-2 font-heading text-4xl font-bold">{clock(stopwatch)}</p><div className="mt-8 flex gap-2"><button onClick={() => setWatch(!watch)} className="btn btn-primary px-2 py-1 text-[9px]">{watch ? <CirclePause size={11} /> : <Play size={11} />}{watch ? 'Pause' : 'Start'}</button><button onClick={() => { setWatch(false); setStopwatch(0) }} className="btn btn-outline px-2 py-1 text-[9px]"><RotateCcw size={11} />Reset</button></div></section></div><div className="grid gap-3 sm:grid-cols-2"><section className="border border-ink p-3"><p className="font-mono text-[9px] uppercase text-ink-muted"><AlarmClock size={12} className="mr-1 inline" />Alarm</p><input type="time" value={alarm} onChange={(e) => setAlarm(e.target.value)} className="mt-3 border border-ink bg-paper-bright p-1" /><p className="mt-2 text-xs text-ink-dim">{alarm ? 'Set for ' + alarm : 'No alarm set.'}</p></section><section className="border border-ink p-3"><p className="font-mono text-[9px] uppercase text-ink-muted">World clock</p><select value={zone} onChange={(e) => setZone(e.target.value)} className="mt-3 w-full border border-ink bg-paper-bright p-1 text-xs">{ZONES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select><p className="mt-3 font-heading text-2xl font-bold">{new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now)}</p></section></div>{notice && <p className="border border-accent-yellow bg-accent-yellow/15 p-2 text-xs">{notice} <button onClick={() => setNotice('')} className="underline">Dismiss</button></p>}<div><p className="mb-2 font-mono text-[9px] uppercase text-ink-muted">Daily study progress · last 12 weeks</p><div className="grid w-max grid-flow-col grid-rows-7 gap-1">{heat.map((d) => <i key={d.date} title={d.date + ': ' + d.count + ' events'} className="h-3 w-3 border border-ink/10" style={{ background: shade(d.count) }} />)}</div></div></div>
}

function VideoPlayer({ source, progress }: { source: LearningSource; progress: (id: string, value: number) => void }) {
  const frame = useRef<HTMLIFrameElement>(null); const last = useRef(source.progressPercent); const [played, setPlayed] = useState(0); const [duration, setDuration] = useState(source.durationSeconds || 0)
  useEffect(() => { const message = (event: MessageEvent) => { if (event.source !== frame.current?.contentWindow) return; try { const payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; const current = Number(payload?.info?.currentTime); const total = Number(payload?.info?.duration); if (Number.isFinite(total) && total > 0) setDuration(total); if (!Number.isFinite(current) || current < 0) return; setPlayed(current); const percent = total > 0 ? Math.min(100, current / total * 100) : 0; if (percent >= 100 || Math.abs(percent - last.current) >= 2) { last.current = percent; progress(source.id, percent) } } catch { /* Ignore other postMessage events. */ } }; window.addEventListener('message', message); const timer = window.setInterval(() => { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'getCurrentTime', args: [] }), '*'); frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'getDuration', args: [] }), '*') }, 4000); return () => { window.removeEventListener('message', message); window.clearInterval(timer) } }, [progress, source.id])
  return <div><iframe ref={frame} title={source.name} src={'https://www.youtube.com/embed/' + encodeURIComponent(source.youtubeId || '') + '?enablejsapi=1&rel=0'} className="aspect-video w-full border border-ink" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*')} /><div className="mt-2 flex justify-between font-mono text-[9px] text-ink-muted"><span>Watched time updates progress automatically.</span><span>{clock(played)} / {duration ? clock(duration) : '—'}</span></div><input type="range" min="0" max="100" value={source.progressPercent} onChange={(e) => progress(source.id, Number(e.target.value))} className="mt-1 w-full" /></div>
}

function Sources({ topic, source, content, choose, addFiles, addTranscript, addVideo, progress, remove }: { topic: LearningTopic; source: LearningSource | null; content: string; choose: (id: string) => void; addFiles: (f: File[]) => void; addTranscript: () => void; addVideo: () => void; progress: (id: string, p: number) => void; remove: (s: LearningSource) => void }) {
  const input = useRef<HTMLInputElement>(null); const [saving, setSaving] = useState(false)
  const saveProgress = () => { if (!source) return; setSaving(true); progress(source.id, source.progressPercent); window.setTimeout(() => setSaving(false), 600) }
  useEffect(() => { if (!source) return; const reminder = window.setTimeout(() => { if (document.visibilityState === 'visible' && window.confirm('Save your current study progress?')) saveProgress() }, 8 * 60 * 1000); return () => window.clearTimeout(reminder) }, [source?.id])
  return <div className="grid min-h-[540px] grid-cols-1 lg:grid-cols-[165px_1fr]"><aside className="border-b border-ink/20 bg-paper p-3 lg:border-b-0 lg:border-r"><div className="flex justify-between"><span className="font-mono text-[9px] uppercase text-ink-muted">Sources</span><button onClick={() => input.current?.click()}><Upload size={14} /></button><input ref={input} className="hidden" type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown,.srt,.vtt" onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = '' }} /></div><div className="mt-3 max-h-64 space-y-1 overflow-y-auto">{topic.sources.map((item) => <button key={item.id} onClick={() => choose(item.id)} className={cx('w-full border p-2 text-left font-mono text-[10px]', source?.id === item.id ? 'border-ink bg-paper-muted' : 'border-transparent')}><span className="flex gap-1">{item.kind === 'video' ? <Video size={12} /> : <FileText size={12} />}<span className="truncate">{item.name}</span></span><small className="mt-1 block text-[8px] text-ink-muted">{Math.round(item.progressPercent)}% studied</small></button>)}</div><button onClick={addTranscript} className="mt-3 w-full border border-dashed border-ink-muted p-2 font-mono text-[9px]">+ TRANSCRIPT</button><button onClick={addVideo} className="mt-1 w-full border border-dashed border-ink-muted p-2 font-mono text-[9px]">+ VIDEO LINK</button></aside><div className="p-4">{!source ? <div className="grid h-full place-items-center text-center text-ink-dim"><div><FolderOpen className="mx-auto" /><p className="mt-2 text-sm">Add a source to begin.</p><p className="text-xs">Drawing is only in the dedicated Drawing Pane.</p></div></div> : <div className="space-y-3"><div className="flex justify-between gap-3"><div><h3 className="font-heading text-lg font-bold">{source.name}</h3><p className="font-mono text-[9px] uppercase text-ink-muted">{source.kind} · {Math.round(source.progressPercent)}% studied</p></div><div className="flex gap-2"><button onClick={saveProgress} className="btn btn-yellow h-fit px-2 py-1 text-[9px]">{saving ? 'Saved' : 'Save progress'}</button><button onClick={() => remove(source)} className="btn btn-outline h-fit px-2 py-1 text-[9px]">Remove</button></div></div>{source.kind === 'video' ? <VideoPlayer source={source} progress={progress} /> : source.mimeType === 'application/pdf' || source.name.endsWith('.pdf') ? <iframe title={source.name} src={learningSourceAssetUrl(topic.id, source.id)} className="h-72 w-full border border-ink" /> : <div onScroll={(e) => { const element = e.currentTarget; progress(source.id, element.scrollHeight > element.clientHeight ? (element.scrollTop + element.clientHeight) / element.scrollHeight * 100 : 100) }} className="max-h-72 overflow-y-auto border border-ink bg-[#fffdf7] p-4 font-mono text-xs leading-6 whitespace-pre-wrap">{content}</div>}</div>}</div></div>
}

function Kanban({ cards, save, remove }: { cards: KanbanCard[]; save: (c: Partial<KanbanCard> & { columnName?: string }) => void; remove: (c: KanbanCard) => void }) {
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('')
  return <div className="p-3"><div className="flex gap-2"><input value={title} onChange={(e) => setTitle(e.target.value)} className="search-input min-w-0 flex-1 py-1 text-xs" placeholder="New task" /><input value={description} onChange={(e) => setDescription(e.target.value)} className="search-input min-w-0 flex-1 py-1 text-xs" placeholder="Detail" /><button onClick={() => { if (title) { save({ title, description, columnName: 'backlog' }); setTitle(''); setDescription('') } }} className="btn btn-outline px-2 py-1 text-[9px]"><Plus size={11} />Task</button></div><div className="mt-3 overflow-x-auto"><div className="grid min-w-[800px] grid-cols-5 gap-2">{COLUMNS.map(([id, label], i) => <section key={id} className="min-h-96 border border-ink bg-paper"><p className="border-b border-ink bg-paper-dim p-2 font-mono text-[9px] uppercase">{label}</p><div className="space-y-2 p-2">{cards.filter((c) => c.column_name === id).map((c) => <article key={c.id} className="border border-ink bg-paper-bright p-2"><p className="text-xs font-semibold">{c.title}</p>{c.description && <p className="mt-1 text-[11px] text-ink-dim">{c.description}</p>}<div className="mt-2 flex justify-between"><span><button disabled={i === 0} onClick={() => save({ ...c, columnName: COLUMNS[i - 1][0], sourceRef: c.source_ref })}><ChevronLeft size={12} /></button><button disabled={i === COLUMNS.length - 1} onClick={() => save({ ...c, columnName: COLUMNS[i + 1][0], sourceRef: c.source_ref })}><ChevronRight size={12} /></button></span><button onClick={() => window.confirm('Delete ' + c.title + '?') && remove(c)}><Trash2 size={12} /></button></div></article>)}</div></section>)}</div></div></div>
}

function Flashcards({ topicId, cards, save, remove, review }: { topicId: string; cards: Flashcard[]; save: (c: Parameters<typeof saveFlashcard>[1]) => void; remove: (c: Flashcard) => void; review: (c: Flashcard, good: boolean) => void }) {
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [i, setI] = useState(0)
  const [answer, setAnswer] = useState(false)
  const card = cards[i % Math.max(1, cards.length)]
  const next = () => {
    setI(current => cards.length ? (current + 1) % cards.length : 0)
    setAnswer(false)
  }
  return <div className="space-y-3 p-4"><div className="border border-ink p-3"><input value={front} onChange={(e) => setFront(e.target.value)} className="search-input w-full py-1 text-xs" placeholder="Front / question" /><textarea value={back} onChange={(e) => setBack(e.target.value)} className="search-input mt-2 w-full p-2 text-xs" rows={2} placeholder="Back / answer" /><button onClick={() => { if (front && back) { save({ front, back, difficulty: 'intermediate', learningStyle: 'recall', generated: false }); setFront(''); setBack('') } }} className="btn btn-outline mt-2 px-2 py-1 text-[9px]"><Plus size={11} />Create</button></div>{card ? <section className="border-2 border-ink p-3 shadow-hard-sm"><p className="flex justify-between font-mono text-[9px] text-ink-muted"><span>Study {i + 1}/{cards.length}</span><span>{card.correct_count || 0}/{card.review_count || 0} correct</span></p><button onClick={() => setAnswer(!answer)} className="mt-3 grid min-h-28 w-full place-items-center border border-dashed border-ink-muted bg-[#fffdf7] p-3 text-center"><strong className="font-heading text-lg">{answer ? card.back : card.front}</strong></button>{answer && <div className="mt-2 flex justify-between"><button onClick={() => { review(card, false); next() }} className="btn btn-outline px-2 py-1 text-[9px]">Needs review</button><button onClick={() => { review(card, true); next() }} className="btn btn-primary px-2 py-1 text-[9px]"><Check size={11} />Got it</button></div>}</section> : <p className="text-center text-xs text-ink-dim">Create cards to start reviewing.</p>}<div className="flex justify-between border-t border-ink/20 pt-2"><span className="font-mono text-[9px] uppercase text-ink-muted">{cards.length} cards</span><a href={flashcardExportUrl(topicId)} download className="btn btn-yellow px-2 py-1 text-[9px]"><Download size={11} />Anki CSV</a></div><div className="max-h-28 space-y-1 overflow-y-auto">{cards.map((c) => <div key={c.id} className="flex justify-between border border-ink-muted/40 p-2 text-xs"><span className="truncate">{c.front}</span><button onClick={() => window.confirm('Delete ' + c.front + '?') && remove(c)}><Trash2 size={12} /></button></div>)}</div></div>
}

function Library() {
  const navigate = useNavigate(); const [topics, setTopics] = useState<LearningTopicSummary[]>([]); const [title, setTitle] = useState(''); const [error, setError] = useState(''); const load = useCallback(() => listLearningTopics().then(setTopics).catch((e) => setError(e.message)), []); useEffect(() => { void load() }, [load])
  const create = async () => { if (!title.trim()) return; try { const t = await createLearningTopic({ title }); navigate('/self-learning/topic/' + t.id) } catch (e) { setError(e instanceof Error ? e.message : 'Could not create topic') } }
  return <main className="min-h-screen bg-paper p-6"><header className="mx-auto flex max-w-6xl justify-between border-b-2 border-ink pb-4"><button onClick={() => navigate('/')} className="flex gap-2"><SageWeaveLogo size={28} /><b>SageWeave</b></button><span className="font-mono text-[10px] uppercase text-ink-muted">Self Learning</span></header><div className="mx-auto max-w-6xl py-10"><h1 className="font-heading text-4xl font-bold uppercase">Study library</h1><div className="mt-5 flex max-w-xl gap-2"><input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} className="search-input flex-1" placeholder="New topic name" /><button onClick={() => void create()} className="btn btn-yellow"><Plus size={14} />New topic</button></div>{error && <p className="mt-3 text-sm text-accent-red">{error}</p>}<div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{topics.map((t) => <button key={t.id} onClick={() => navigate('/self-learning/topic/' + t.id)} className="border-2 border-ink bg-paper-bright p-5 text-left shadow-hard-sm"><span className="badge badge-blue">{t.status}</span><h2 className="mt-3 font-heading text-xl font-bold">{t.title}</h2><p className="mt-2 font-mono text-[10px] text-ink-muted">{t.progress}% complete · {t.source_count} sources</p></button>)}</div></div></main>
}


const WORKBENCH_PANELS = [
  { id: 'video', title: 'Video & sources', icon: Video },
  { id: 'notes', title: 'Notes', icon: StickyNote },
  { id: 'assistant', title: 'AI assistant', icon: Bot },
  { id: 'drawing', title: 'Drawing', icon: PenLine },
  { id: 'tools', title: 'Study tools', icon: Clock },
  { id: 'kanban', title: 'Kanban', icon: FolderOpen },
  { id: 'flashcards', title: 'Flashcards', icon: BrainCircuit },
] as const

type WorkbenchPanelId = typeof WORKBENCH_PANELS[number]['id']
type DockZone = 'float' | 'left' | 'right' | 'top' | 'bottom'
type PanelPlacement = DockZone | 'closed'
type PanelPlacements = Record<WorkbenchPanelId, PanelPlacement>
type ActivePanels = Record<DockZone, WorkbenchPanelId | null>

const PANEL_IDS = WORKBENCH_PANELS.map((panel) => panel.id) as WorkbenchPanelId[]
const DOCK_ZONES: DockZone[] = ['float', 'left', 'right', 'top', 'bottom']
const CLOSED_PANELS: PanelPlacements = { video: 'closed', notes: 'closed', assistant: 'closed', drawing: 'closed', tools: 'closed', kanban: 'closed', flashcards: 'closed' }
const EMPTY_ACTIVE_PANELS: ActivePanels = { float: null, left: null, right: null, top: null, bottom: null }

function PanelGlyph({ id, size = 14 }: { id: WorkbenchPanelId; size?: number }) {
  const panel = WORKBENCH_PANELS.find((item) => item.id === id)!
  const Icon = panel.icon
  return <Icon size={size} />
}

function panelTitle(id: WorkbenchPanelId) {
  return WORKBENCH_PANELS.find((item) => item.id === id)!.title
}

function TabbedPanel({ zone, panels, active, activate, close, render, onHeaderPointerDown }: { zone: DockZone; panels: WorkbenchPanelId[]; active: WorkbenchPanelId | null; activate: (id: WorkbenchPanelId) => void; close: (id: WorkbenchPanelId) => void; render: (id: WorkbenchPanelId) => ReactNode; onHeaderPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void }) {
  const shown = active && panels.includes(active) ? active : panels[0]
  if (!shown) return null
  return <section className="flex h-full min-h-0 flex-col bg-paper-bright">
    <header onPointerDown={onHeaderPointerDown} className={cx('flex min-h-10 shrink-0 items-stretch justify-between border-b border-ink bg-paper-dim', onHeaderPointerDown && 'cursor-move touch-none')}>
      <div className="flex min-w-0 flex-1 overflow-x-auto">
        {panels.map((id) => <div key={id} className={cx('flex shrink-0 items-center border-r border-ink', shown === id ? 'bg-paper-bright' : 'bg-paper-dim text-ink-muted')}>
          <button onClick={() => activate(id)} className="flex h-full items-center gap-2 px-3 font-mono text-[9px] font-bold uppercase tracking-wide"><PanelGlyph id={id} size={12} />{panelTitle(id)}</button>
          <button aria-label={'Close ' + panelTitle(id)} title="Close tab" onClick={() => close(id)} className="mr-1 p-1 hover:bg-ink/10"><X size={11} /></button>
        </div>)}
      </div>
      <span className="flex shrink-0 items-center border-l border-ink px-2 font-mono text-[8px] uppercase text-ink-muted">{zone === 'float' ? 'Window' : zone}</span>
    </header>
    <div className="min-h-0 flex-1 overflow-auto">{render(shown)}</div>
  </section>
}

function ResizableTopPanel({ children }: { children: ReactNode }) {
  const [height, handleRef] = useResize(300, 190, 520, 'down')
  return <div className="relative flex shrink-0 flex-col border-b-2 border-ink" style={{ height }}>
    <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    <div ref={handleRef} title="Drag to resize" className="group h-1 shrink-0 cursor-row-resize hover:bg-accent-yellow/40 active:bg-accent-yellow/70">
      <div className="mx-auto flex w-fit gap-1 opacity-0 group-hover:opacity-100">{[0, 1, 2].map((i) => <span key={i} className="h-0.5 w-3 rounded-full bg-ink-muted" />)}</div>
    </div>
  </div>
}

function FloatingPanel({ panels, active, activate, close, render }: { panels: WorkbenchPanelId[]; active: WorkbenchPanelId | null; activate: (id: WorkbenchPanelId) => void; close: (id: WorkbenchPanelId) => void; render: (id: WorkbenchPanelId) => ReactNode }) {
  const [position, setPosition] = useState({ x: 190, y: 52 })
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!drag.current) return
      setPosition({ x: Math.max(8, drag.current.left + event.clientX - drag.current.x), y: Math.max(8, drag.current.top + event.clientY - drag.current.y) })
    }
    const end = () => { drag.current = null }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end) }
  }, [])
  if (!panels.length) return null
  return <div className="absolute z-40 min-h-[300px] min-w-[360px] resize overflow-hidden border-2 border-ink bg-paper-bright shadow-hard" style={{ left: position.x, top: position.y, width: 'min(760px, calc(100% - 96px))', height: 'min(610px, calc(100% - 72px))' }}>
    <TabbedPanel zone="float" panels={panels} active={active} activate={activate} close={close} render={render} onHeaderPointerDown={(event) => { if (event.target instanceof Element && event.target.closest('button')) return; drag.current = { x: event.clientX, y: event.clientY, left: position.x, top: position.y } }} />
  </div>
}

function Workspace() {
  const navigate = useNavigate()
  const { topicId = '' } = useParams()
  const [topic, setTopic] = useState<LearningTopic | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [transcript, setTranscript] = useState('')
  const [transcriptModal, setTranscriptModal] = useState(false)
  const [question, setQuestion] = useState('')
  const [pendingDrawingId, setPendingDrawingId] = useState<string | null>(null)
  const [layoutMenu, setLayoutMenu] = useState(false)
  const [placements, setPlacements] = useState<PanelPlacements>(CLOSED_PANELS)
  const [activePanels, setActivePanels] = useState<ActivePanels>(EMPTY_ACTIVE_PANELS)
  const [focusedPanel, setFocusedPanel] = useState<WorkbenchPanelId | null>(null)
  const provider = useMemo(() => resolveChatProvider(getChatSettings()), [])

  const refresh = useCallback(async () => {
    try {
      setLoading(true)
      const nextTopic = await getLearningTopic(topicId)
      setTopic(nextTopic)
      setSourceId((current) => current && nextTopic.sources.some((source) => source.id === current) ? current : nextTopic.sources[0]?.id || null)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load topic')
    } finally {
      setLoading(false)
    }
  }, [topicId])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    if (!topic) return
    const restored = { ...CLOSED_PANELS }
    for (const id of PANEL_IDS) {
      const saved = topic.layout?.[id]?.dock
      restored[id] = saved && (saved === 'closed' || DOCK_ZONES.includes(saved)) ? saved : 'closed'
    }
    const restoredActive = { ...EMPTY_ACTIVE_PANELS }
    for (const zone of DOCK_ZONES) restoredActive[zone] = PANEL_IDS.find((id) => restored[id] === zone) || null
    setPlacements(restored)
    setActivePanels(restoredActive)
    setFocusedPanel(PANEL_IDS.find((id) => restored[id] !== 'closed') || null)
  }, [topic?.id])

  const source = topic?.sources.find((item) => item.id === sourceId) || null
  useEffect(() => {
    if (!topic || !source || source.kind === 'video') { setContent(''); return }
    let alive = true
    void getLearningSourceContent(topic.id, source.id).then((result) => { if (alive) setContent(result.source.content) }).catch((cause) => { if (alive) setError(cause instanceof Error ? cause.message : 'Could not load source') })
    return () => { alive = false }
  }, [source?.id, topic?.id])
  useEffect(() => {
    if (!topic) return
    const lookup = new Map<string, LearningStroke[]>()
    for (const document of drawingDocuments(topic.strokes)) {
      lookup.set(document.id, document.strokes)
      for (const stroke of document.strokes) lookup.set(stroke.id, document.strokes)
    }
    ;(window as Window & { sageWeaveDrawings?: Map<string, LearningStroke[]> }).sageWeaveDrawings = lookup
  }, [topic?.strokes])
  useEffect(() => {
    const reload = () => void refresh()
    window.addEventListener('sageweave:refresh-topic', reload)
    return () => window.removeEventListener('sageweave:refresh-topic', reload)
  }, [refresh])

  const run = async <T,>(operation: () => Promise<T>) => {
    try {
      const result = await operation()
      await refresh()
      return result
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Action failed')
      return undefined
    }
  }

  if (loading && !topic) return <div className="grid h-screen place-items-center bg-paper"><Loader2 className="animate-spin" /></div>
  if (!topic) return <div className="grid h-screen place-items-center bg-paper">{error || 'Topic unavailable'}</div>

  const persistPlacements = (next: PanelPlacements) => {
    const nextLayout: Record<string, IslandLayout> = { ...DEFAULT_LAYOUT, ...(topic.layout || {}) }
    for (const id of PANEL_IDS) nextLayout[id] = { ...(nextLayout[id] || DEFAULT_LAYOUT[id]), collapsed: next[id] === 'closed', dock: next[id] }
    void saveLearningLayout(topic.id, nextLayout).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not save layout'))
  }
  const activatePanel = (zone: DockZone, id: WorkbenchPanelId) => {
    setActivePanels((current) => ({ ...current, [zone]: id }))
    setFocusedPanel(id)
  }
  const movePanel = (id: WorkbenchPanelId, zone: DockZone) => {
    const next = { ...placements, [id]: zone }
    setPlacements(next)
    setActivePanels((current) => {
      const updated = { ...current, [zone]: id }
      for (const oldZone of DOCK_ZONES) if (oldZone !== zone && updated[oldZone] === id) updated[oldZone] = PANEL_IDS.find((candidate) => next[candidate] === oldZone) || null
      return updated
    })
    setFocusedPanel(id)
    persistPlacements(next)
    setLayoutMenu(false)
  }
  const openPanel = (id: WorkbenchPanelId) => {
    const currentZone = placements[id]
    if (currentZone === 'closed') movePanel(id, 'float')
    else activatePanel(currentZone, id)
  }
  const closePanel = (id: WorkbenchPanelId) => {
    const oldZone = placements[id]
    if (oldZone === 'closed') return
    const next = { ...placements, [id]: 'closed' as const }
    setPlacements(next)
    setActivePanels((current) => ({ ...current, [oldZone]: current[oldZone] === id ? PANEL_IDS.find((candidate) => next[candidate] === oldZone) || null : current[oldZone] }))
    setFocusedPanel((current) => current === id ? null : current)
    persistPlacements(next)
  }
  const closeAllPanels = () => {
    const next = { ...CLOSED_PANELS }
    setPlacements(next)
    setActivePanels({ ...EMPTY_ACTIVE_PANELS })
    setFocusedPanel(null)
    persistPlacements(next)
    setLayoutMenu(false)
  }
  const panelsIn = (zone: DockZone) => PANEL_IDS.filter((id) => placements[id] === zone)

  const renderPanel = (id: WorkbenchPanelId): ReactNode => {
    if (id === 'video') return <Sources topic={topic} source={source} content={content} choose={setSourceId} addFiles={(files) => void run(async () => { for (const file of files) await uploadLearningSource(topic.id, file, kind(file)) })} addTranscript={() => setTranscriptModal(true)} addVideo={() => { const url = window.prompt('Paste a YouTube link'); if (url) void run(() => addLearningVideo(topic.id, url)) }} progress={(source, progress) => void run(() => updateLearningProgress(topic.id, source, progress))} remove={(item) => window.confirm('Remove ' + item.name + '?') && void run(() => deleteLearningSource(topic.id, item.id))} />
    if (id === 'notes') return <Notebook notes={topic.notes} embeddedDrawingId={pendingDrawingId} onEmbedded={() => setPendingDrawingId(null)} save={(note) => run(() => saveLearningNote(topic.id, note))} remove={async (note) => {
      try { await deleteLearningNote(topic.id, note.id); await refresh(); return true }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete note'); return false }
    }} />
    if (id === 'assistant') return <div className="flex h-full min-h-[360px] flex-col">
      <div className="flex-1 space-y-2 overflow-y-auto p-3">{topic.messages.length ? topic.messages.map((message) => <div key={message.id} className={cx('border p-2 text-xs', message.role === 'user' ? 'ml-6 bg-paper-dim' : 'mr-3 bg-[#fffdf7]')}><p className="mb-1 font-mono text-[8px] uppercase text-ink-muted">{message.role}</p>{message.content}</div>) : <p className="text-sm text-ink-dim">Ask questions about indexed sources and Markdown notes.</p>}</div>
      <form onSubmit={(event) => { event.preventDefault(); if (!question.trim()) return; void chatLearningTopic(topic.id, { question, provider, audienceLevel: getChatSettings().audienceLevel }).then(() => { setQuestion(''); return refresh() }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not send question')) }} className="flex gap-2 border-t border-ink p-3"><input value={question} onChange={(event) => setQuestion(event.target.value)} className="search-input flex-1 py-1 text-xs" placeholder="Ask the study assistant" /><button className="btn btn-primary px-2"><Send size={13} /></button></form>
    </div>
    if (id === 'drawing') return <div><Drawing strokes={topic.strokes} saveDrawing={async (layers) => {
      const drawingId = crypto.randomUUID()
      const saved = await run(async () => { for (const [index, layer] of layers.entries()) await saveLearningStroke(topic.id, { surface: 'drawing:' + drawingId, locator: 'layer:' + (index + 1), points: layer.points, color: layer.color, width: layer.width }); return true })
      return saved === true
    }} removeDrawing={async (drawingStrokes) => {
      const removed = await run(async () => { for (const stroke of drawingStrokes) await deleteLearningStroke(topic.id, stroke.id); return true })
      return removed === true
    }} embedDrawing={(drawingId) => { setPendingDrawingId(drawingId); openPanel('notes') }} /><p className="border-t border-ink/20 p-2 font-mono text-[9px] text-ink-muted">Save commits all current stroke layers as one drawing. Embedding opens Notes and renders the complete drawing inside the active note.</p></div>
    if (id === 'tools') return <Tools days={topic.dailyActivity || []} />
    if (id === 'kanban') return <Kanban cards={topic.kanbanCards} save={(card) => void run(() => saveKanbanCard(topic.id, card))} remove={(card) => void run(() => deleteKanbanCard(topic.id, card.id))} />
    return <Flashcards topicId={topic.id} cards={topic.flashcards} save={(card) => void run(() => saveFlashcard(topic.id, card))} remove={(card) => void run(() => deleteFlashcard(topic.id, card.id))} review={(card, good) => void run(() => reviewFlashcard(topic.id, card.id, good))} />
  }
  const dock = (zone: DockZone) => <TabbedPanel zone={zone} panels={panelsIn(zone)} active={activePanels[zone]} activate={(id) => activatePanel(zone, id)} close={closePanel} render={renderPanel} />

  return <main className="flex h-screen min-h-[640px] flex-col overflow-hidden bg-paper">
    <header className="relative z-50 flex min-h-16 shrink-0 items-center justify-between border-b-2 border-ink bg-paper-bright px-4">
      <button onClick={() => navigate('/self-learning')} className="flex items-center gap-2"><SageWeaveLogo size={27} /><ArrowLeft size={16} /></button>
      <div className="min-w-0 px-3 text-center"><h1 className="truncate font-heading text-lg font-bold">{topic.title}</h1><p className="font-mono text-[9px] uppercase text-ink-muted">{topic.progress}% complete · {topic.sources.length} sources · {provider ? provider.id + ' ready' : 'retrieval only'}</p></div>
      <div className="flex items-center gap-2">
        <button onClick={() => void run(() => updateLearningTopic(topic.id, { status: topic.status === 'paused' ? 'active' : 'paused' }))} className="btn btn-outline px-2 py-1 text-[9px]">{topic.status === 'paused' ? <Play size={11} /> : <CirclePause size={11} />}{topic.status === 'paused' ? 'Resume' : 'Pause'}</button>
        <div className="relative">
          <button onClick={() => setLayoutMenu((open) => !open)} className="btn btn-yellow px-2 py-1 text-[9px]"><LayoutDashboard size={12} />Layout<ChevronDown size={11} /></button>
          {layoutMenu && <><button aria-label="Close layout menu" onClick={() => setLayoutMenu(false)} className="fixed inset-0 z-40 cursor-default" /><div className="absolute right-0 top-[calc(100%+8px)] z-50 w-72 border-2 border-ink bg-paper-bright p-3 text-left shadow-hard-sm">
            <p className="font-mono text-[9px] font-bold uppercase tracking-widest">Panel layout</p>
            <p className="mt-1 text-xs text-ink-dim">{focusedPanel ? 'Move “' + panelTitle(focusedPanel) + '”' : 'Open or select a sidebar panel first.'}</p>
            <div className="mt-3 grid grid-cols-5 gap-1">{[
              ['float', AppWindow, 'Window'], ['left', PanelLeft, 'Left'], ['right', PanelRight, 'Right'], ['top', PanelTop, 'Top'], ['bottom', PanelBottom, 'Bottom'],
            ].map(([zone, Icon, label]) => <button key={zone as string} disabled={!focusedPanel} title={'Move to ' + label} onClick={() => focusedPanel && movePanel(focusedPanel, zone as DockZone)} className="flex flex-col items-center gap-1 border border-ink p-2 font-mono text-[8px] uppercase hover:bg-accent-yellow/30 disabled:cursor-not-allowed disabled:opacity-35"><Icon size={15} />{label as string}</button>)}</div>
            <div className="mt-3 flex justify-between border-t border-ink/20 pt-3"><button disabled={!focusedPanel} onClick={() => focusedPanel && closePanel(focusedPanel)} className="font-mono text-[9px] uppercase text-ink-muted disabled:opacity-35">Close active</button><button onClick={closeAllPanels} className="font-mono text-[9px] uppercase text-accent-red">Close all</button></div>
          </div></>}
        </div>
      </div>
    </header>
    {error && <div className="shrink-0 border-b border-accent-red bg-paper-bright px-4 py-2 text-xs text-accent-red">{error}</div>}
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      <aside className="flex w-14 shrink-0 flex-col border-r-2 border-ink bg-paper-dim py-2 xl:w-44">
        <p className="hidden px-3 pb-2 font-mono text-[8px] font-bold uppercase tracking-widest text-ink-muted xl:block">Workspace panels</p>
        {WORKBENCH_PANELS.map((panel) => { const open = placements[panel.id] !== 'closed'; return <button key={panel.id} title={panel.title + (open ? ' · ' + placements[panel.id] : '')} onClick={() => openPanel(panel.id)} className={cx('relative flex min-h-11 items-center gap-3 border-y border-transparent px-3 text-left hover:bg-paper-bright xl:px-4', focusedPanel === panel.id && open && 'border-ink bg-paper-bright')}><PanelGlyph id={panel.id} size={17} /><span className="hidden flex-1 font-mono text-[9px] font-bold uppercase xl:block">{panel.title}</span>{open && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent-blue xl:static" />}</button> })}
        <div className="mt-auto hidden border-t border-ink/20 px-3 pt-3 font-mono text-[8px] leading-4 text-ink-muted xl:block">Open tools here, then use Layout to dock the active tab.</div>
      </aside>
      {panelsIn('left').length > 0 && <ResizableSidebar side="left" defaultWidth={360} minWidth={280} maxWidth={640} className="bg-paper-bright">{dock('left')}</ResizableSidebar>}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {panelsIn('top').length > 0 && <ResizableTopPanel>{dock('top')}</ResizableTopPanel>}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <section className="grid min-w-0 flex-1 place-items-center overflow-auto p-6"><div className="max-w-xl border-2 border-dashed border-ink/30 bg-paper-bright p-8 text-center"><LayoutDashboard size={32} className="mx-auto text-ink-muted" /><h2 className="mt-3 font-heading text-xl font-bold">Build your study layout</h2><p className="mt-2 text-sm text-ink-dim">Video, notes, drawing, and every study tool now use the same tab and docking system.</p><div className="mt-5 flex flex-wrap justify-center gap-2"><button onClick={() => openPanel('video')} className="btn btn-yellow"><Video size={13} />Open video & sources</button><button onClick={() => openPanel('notes')} className="btn btn-outline"><StickyNote size={13} />Open notes</button></div></div></section>
          {panelsIn('right').length > 0 && <ResizableSidebar side="right" defaultWidth={380} minWidth={280} maxWidth={640} className="bg-paper-bright">{dock('right')}</ResizableSidebar>}
        </div>
        {panelsIn('bottom').length > 0 && <ResizableBottomPanel defaultHeight={300} minHeight={190} maxHeight={520} className="bg-paper-bright">{dock('bottom')}</ResizableBottomPanel>}
      </div>
      <FloatingPanel panels={panelsIn('float')} active={activePanels.float} activate={(id) => activatePanel('float', id)} close={closePanel} render={renderPanel} />
    </div>
    {transcriptModal && <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/35 p-4"><div className="w-full max-w-xl border-2 border-ink bg-paper-bright p-5"><div className="flex justify-between"><h2 className="font-heading text-lg font-bold">Index transcript</h2><button onClick={() => setTranscriptModal(false)}><X size={16} /></button></div><textarea value={transcript} onChange={(event) => setTranscript(event.target.value)} className="search-input mt-3 min-h-48 w-full p-2 text-xs" placeholder="Paste a video transcript" /><div className="mt-3 flex justify-end gap-2"><button onClick={() => setTranscriptModal(false)} className="btn btn-outline">Cancel</button><button onClick={() => { if (transcript.trim()) { void run(() => addLearningTranscript(topic.id, { content: transcript })); setTranscript(''); setTranscriptModal(false) } }} className="btn btn-yellow">Index</button></div></div></div>}
  </main>
}

export function SelfLearningPage() { return useParams().topicId ? <Workspace /> : <Library /> }
