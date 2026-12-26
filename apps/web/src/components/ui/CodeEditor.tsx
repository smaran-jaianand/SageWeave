import { useRef, useEffect, useCallback, useMemo, type CSSProperties, type KeyboardEvent as ReactKBEvent } from 'react'
import type { EditorPreferences } from '@/services/settings/appPreferences'

// ─── Syntax highlighter ───────────────────────────────────────────────────────
const KEYWORDS = new Set([
  'const','let','var','function','class','import','export','from','return',
  'if','else','for','while','try','catch','throw','new','this','type',
  'interface','async','await','void','null','undefined','true','false','in',
  'of','default','extends','implements','readonly','private','public',
  'protected','static','abstract','declare','namespace','enum','as',
  'typeof','instanceof','break','continue','switch','case','do','delete',
])

function escHtml(s: string) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
}

interface FindMatch { start: number; end: number }

function highlightCode(code: string, lang: string, match?: FindMatch): string {
  const out: string[] = []
  const append = (start: number, text: string, className?: string) => {
    let markup = escHtml(text)
    if (match && match.start < start + text.length && match.end > start) {
      const before = Math.max(0, match.start - start)
      const after = Math.min(text.length, match.end - start)
      markup = escHtml(text.slice(0, before)) +
        '<mark class="editor-find-match">' + escHtml(text.slice(before, after)) + '</mark>' +
        escHtml(text.slice(after))
    }
    out.push(className ? `<span class="${className}">${markup}</span>` : markup)
  }
  if (lang === 'Markdown') {
    append(0, code)
    return out.join('')
  }
  let i = 0
  while (i < code.length) {
    // Line comment
    if (code[i] === '/' && code[i+1] === '/') {
      const end = code.indexOf('\n', i)
      const chunk = end === -1 ? code.slice(i) : code.slice(i, end)
      append(i, chunk, 'code-cmt')
      i = end === -1 ? code.length : end
      continue
    }
    // Block comment
    if (code[i] === '/' && code[i+1] === '*') {
      const end = code.indexOf('*/', i + 2)
      const chunk = end === -1 ? code.slice(i) : code.slice(i, end + 2)
      append(i, chunk, 'code-cmt')
      i = end === -1 ? code.length : end + 2
      continue
    }
    // String literals
    if (code[i] === '"' || code[i] === "'" || code[i] === '`') {
      const q = code[i]; let j = i + 1
      while (j < code.length) {
        if (code[j] === '\\') { j += 2; continue }
        if (code[j] === q) { j++; break }
        j++
      }
      append(i, code.slice(i, j), 'code-str')
      i = j; continue
    }
    // Hex number
    if (code[i] === '0' && code[i+1] === 'x') {
      let j = i + 2
      while (j < code.length && /[0-9a-fA-F]/.test(code[j])) j++
      append(i, code.slice(i, j), 'code-num')
      i = j; continue
    }
    // Decimal number (only if preceded by non-identifier char)
    if (/\d/.test(code[i]) && (i === 0 || !/[a-zA-Z_$]/.test(code[i-1]))) {
      let j = i
      while (j < code.length && /[\d.]/.test(code[j])) j++
      append(i, code.slice(i, j), 'code-num')
      i = j; continue
    }
    // Identifier
    if (/[a-zA-Z_$]/.test(code[i])) {
      let j = i
      while (j < code.length && /[a-zA-Z0-9_$]/.test(code[j])) j++
      const word = code.slice(i, j)
      if (KEYWORDS.has(word)) {
        append(i, word, 'code-kw')
      } else if (/^[A-Z]/.test(word)) {
        append(i, word, 'code-type')
      } else {
        // Function if followed by (
        let k = j
        while (k < code.length && code[k] === ' ') k++
        if (code[k] === '(') append(i, word, 'code-fn')
        else append(i, word)
      }
      i = j; continue
    }
    append(i, code[i])
    i++
  }
  return out.join('')
}

interface EditorPalette {
  background: string
  gutter: string
  foreground: string
  muted: string
  caret: string
  keyword: string
  string: string
  function: string
  type: string
  comment: string
  number: string
  property: string
}

const EDITOR_PALETTES: Record<EditorPreferences['syntaxTheme'], EditorPalette> = {
  workspace: {
    background: 'var(--color-paper-bright)', gutter: 'var(--color-paper)',
    foreground: 'var(--color-ink)', muted: 'var(--color-ink-muted)', caret: 'var(--color-ink)',
    keyword: 'var(--syntax-keyword)', string: 'var(--syntax-string)', function: 'var(--color-blue)',
    type: 'var(--syntax-type)', comment: 'var(--color-ink-muted)', number: 'var(--color-bronze)',
    property: 'var(--syntax-type)',
  },
  'vscode-dark': {
    background: '#1E1E1E', gutter: '#1E1E1E', foreground: '#D4D4D4', muted: '#5A5A5A', caret: '#AEAFAD',
    keyword: '#569CD6', string: '#CE9178', function: '#DCDCAA', type: '#4EC9B0', comment: '#6A9955', number: '#B5CEA8', property: '#9CDCFE',
  },
  monokai: {
    background: '#272822', gutter: '#20211C', foreground: '#F8F8F2', muted: '#75715E', caret: '#F8F8F0',
    keyword: '#F92672', string: '#E6DB74', function: '#A6E22E', type: '#66D9EF', comment: '#75715E', number: '#AE81FF', property: '#FD971F',
  },
  'github-light': {
    background: '#FFFFFF', gutter: '#F6F8FA', foreground: '#24292F', muted: '#8C959F', caret: '#0969DA',
    keyword: '#CF222E', string: '#0A3069', function: '#8250DF', type: '#0550AE', comment: '#6E7781', number: '#0550AE', property: '#953800',
  },
  dracula: {
    background: '#282A36', gutter: '#21222C', foreground: '#F8F8F2', muted: '#6272A4', caret: '#F8F8F0',
    keyword: '#FF79C6', string: '#F1FA8C', function: '#50FA7B', type: '#8BE9FD', comment: '#6272A4', number: '#BD93F9', property: '#FFB86C',
  },
}

// ─── Selection position helper ───────────────────────────────────────────────
export interface SelectionState {
  text: string
  startLine: number
  endLine: number
  hintX: number   // viewport X for hint button
  hintY: number   // viewport Y for hint button
}

// ─── CodeEditor component ─────────────────────────────────────────────────────
interface CodeEditorProps {
  content: string
  lang: string
  preferences: EditorPreferences
  onChange: (v: string) => void
  onSave: () => void
  onSelection?: (sel: SelectionState | null) => void
  findMatch?: FindMatch
  sourceJump?: { key: string; line: number; endLine?: number }
}

export function CodeEditor({ content, lang, preferences, onChange, onSave, onSelection, sourceJump, findMatch }: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const preRef      = useRef<HTMLPreElement>(null)
  const lineNumRef  = useRef<HTMLDivElement>(null)
  const lastJump = useRef<string>()

  const lines     = content.split('\n')
  const lineCount = lines.length
  const palette = EDITOR_PALETTES[preferences.syntaxTheme]
  const lineHeight = preferences.fontSize * 1.6
  const lineHeightCss = `${lineHeight}px`
  const highlighted = useMemo(() => highlightCode(content, lang, findMatch), [content, lang, findMatch])

  const syncScroll = useCallback(() => {
    const ta  = textareaRef.current
    const pre = preRef.current
    const ln  = lineNumRef.current
    if (!ta) return
    if (pre) { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft }
    if (ln)  ln.scrollTop = ta.scrollTop
  }, [])

  const handleKeyDown = useCallback((e: ReactKBEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault(); onSave(); return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const ta    = textareaRef.current!
      const start = ta.selectionStart
      const end   = ta.selectionEnd
      const indent = ' '.repeat(preferences.tabWidth)
      const next  = content.slice(0, start) + indent + content.slice(end)
      onChange(next)
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + indent.length
      })
    }
    // Clear selection hint on Escape
    if (e.key === 'Escape') onSelection?.(null)
  }, [content, onChange, onSave, onSelection, preferences.tabWidth])

  // ── Selection tracking ────────────────────────────────────────────────────
  const computeSelection = useCallback(() => {
    const ta = textareaRef.current
    if (!ta || !onSelection) return
    const { selectionStart, selectionEnd, value } = ta
    if (selectionStart === selectionEnd) {
      onSelection(null)
      return
    }
    const selectedText = value.slice(selectionStart, selectionEnd).trim()
    if (!selectedText || selectedText.length < 2) { onSelection(null); return }

    // Compute line numbers
    const beforeSel  = value.slice(0, selectionStart)
    const startLine  = (beforeSel.match(/\n/g) ?? []).length + 1
    const selContent = value.slice(selectionStart, selectionEnd)
    const endLine    = startLine + (selContent.match(/\n/g) ?? []).length

    // Hint position: use textarea's getBoundingClientRect + selection coords
    // We approximate Y using line height * startLine
    const rect = ta.getBoundingClientRect()
    const lineH = lineHeight
    const hintX = rect.left + rect.width * 0.5
    const hintY = rect.top + (startLine - 1) * lineH + 16 - ta.scrollTop

    onSelection({ text: selectedText, startLine, endLine, hintX, hintY })
  }, [lineHeight, onSelection])

  // Re-sync on content change (pre doesn't scroll itself)
  useEffect(() => { syncScroll() }, [content, syncScroll])
  useEffect(() => {
    const editor = textareaRef.current
    if (!editor || !sourceJump || sourceJump.key === lastJump.current) return
    lastJump.current = sourceJump.key
    const sourceLines = editor.value.split('\n')
    const first = Math.min(sourceJump.line, sourceLines.length)
    const last = Math.min(sourceJump.endLine ?? first, sourceLines.length)
    const offset = first === 1 ? 0 : sourceLines.slice(0, first - 1).join('\n').length + 1
    const length = sourceLines.slice(first - 1, last).join('\n').length
    editor.focus({ preventScroll: true })
    editor.setSelectionRange(offset, offset + length)
    editor.scrollTop = Math.max(0, (first - 3) * lineHeight)
    syncScroll()
  }, [sourceJump, content, lineHeight, syncScroll])
  useEffect(() => {
    const editor = textareaRef.current
    if (!editor || !findMatch || document.activeElement === editor) return
    const line = content.slice(0, findMatch.start).split('\n').length
    editor.setSelectionRange(findMatch.start, findMatch.end)
    editor.scrollTop = Math.max(0, (line - 3) * lineHeight)
    if (!preferences.wordWrap) {
      const column = findMatch.start - (content.lastIndexOf('\n', findMatch.start - 1) + 1)
      editor.scrollLeft = Math.max(0, (column - 12) * preferences.fontSize * 0.6)
    }
    syncScroll()
  }, [findMatch, content, lineHeight, preferences.fontSize, preferences.wordWrap, syncScroll])


  return (
    <div
      className="flex h-full overflow-hidden"
      style={{
        background: palette.background,
        color: palette.foreground,
        '--editor-keyword': palette.keyword,
        '--editor-string': palette.string,
        '--editor-function': palette.function,
        '--editor-type': palette.type,
        '--editor-comment': palette.comment,
        '--editor-number': palette.number,
        '--editor-property': palette.property,
        '--editor-foreground': palette.foreground,
      } as CSSProperties}
    >
      {/* Line numbers */}
      {preferences.showLineNums && (
        <div
          ref={lineNumRef}
          aria-hidden
          className="flex-shrink-0 w-10 overflow-hidden select-none"
          style={{ background: palette.gutter, paddingTop: '16px' }}
        >
          {Array.from({ length: lineCount }, (_, i) => (
            <div
              key={i}
              className="text-right pr-3 font-mono"
              style={{ color: palette.muted, fontSize: preferences.fontSize, lineHeight: lineHeightCss, height: lineHeight }}
            >
              {i + 1}
            </div>
          ))}
        </div>
      )}

      {/* The backdrop and editable surface share the same explicit pixel metrics. */}
      <div className="flex-1 relative min-w-0 overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden
          className="absolute inset-0 m-0 overflow-hidden font-mono pointer-events-none"
          style={{
            color: palette.foreground,
            fontSize: preferences.fontSize,
            lineHeight: lineHeightCss,
            padding: '16px',
            whiteSpace: preferences.wordWrap ? 'pre-wrap' : 'pre',
            overflowWrap: preferences.wordWrap ? 'break-word' : 'normal',
            tabSize: preferences.tabWidth,
          }}
          dangerouslySetInnerHTML={{ __html: highlighted + '\n' }}
        />
        <textarea
          ref={textareaRef}
          value={content}
          onChange={e => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onMouseUp={computeSelection}
          onKeyUp={computeSelection}
          onScroll={syncScroll}
          wrap={preferences.wordWrap ? 'soft' : 'off'}
          className="absolute inset-0 h-full w-full resize-none border-0 bg-transparent font-mono outline-none overflow-auto"
          style={{
            fontSize: preferences.fontSize,
            lineHeight: lineHeightCss,
            padding: '16px',
            color: 'transparent',
            caretColor: palette.caret,
            whiteSpace: preferences.wordWrap ? 'pre-wrap' : 'pre',
            overflowWrap: preferences.wordWrap ? 'break-word' : 'normal',
            tabSize: preferences.tabWidth,
          }}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          autoComplete="off"
        />
      </div>
      {preferences.showMinimap && (
        <div
          aria-hidden
          className="w-12 flex-shrink-0 overflow-hidden px-1.5 py-3 flex flex-col gap-[2px]"
          style={{ background: palette.gutter }}
          title="Code minimap"
        >
          {lines.slice(0, 90).map((line, index) => (
            <span
              key={`${index}-${line.length}`}
              className="h-px block"
              style={{
                width: `${Math.max(16, Math.min(100, (line.trim().length / 56) * 100))}%`,
                background: palette.muted,
                opacity: line.trim() ? 0.65 : 0.12,
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
