import { isValidElement, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const plugins = [remarkGfm]

function ReportDiagram({ source }: { source: string }) {
  const [image, setImage] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    let url: string | undefined
    setImage(null)
    setFailed(false)

    // Diagram authors cannot change the renderer settings or add click handlers.
    const allowedType = /^(?:flowchart\s+(?:TD|TB|BT|RL|LR)\b|graph\s+(?:TD|TB|BT|RL|LR)\b|sequenceDiagram\b)/
    if (source.length > 8_000 || !allowedType.test(source.trimStart()) || /%%\{|(?:^|[;\n])\s*click\b/i.test(source)) {
      setFailed(true)
      return
    }

    void import('mermaid').then(async ({ default: mermaid }) => {
      if (!active) return
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, suppressErrorRendering: true })
      await mermaid.parse(source)
      if (!active) return
      const { svg } = await mermaid.render(`report-diagram-${crypto.randomUUID()}`, source)
      if (!active) return
      url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      setImage(url)
    }).catch(() => { if (active) setFailed(true) })

    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [source])

  return (
    <figure className="report-diagram">
      {image && <div className="report-scroll"><img src={image} alt="Codebase diagram. The text definition is below." /></div>}
      {!image && <figcaption role="status">{failed ? 'Diagram unavailable. View its source below.' : 'Rendering diagram…'}</figcaption>}
      <details open={failed || undefined}>
        <summary>Diagram source</summary>
        <pre><code>{source}</code></pre>
      </details>
    </figure>
  )
}

function ReportCode({ language, source }: { language: string; source: string }) {
  const [copyLabel, setCopyLabel] = useState('Copy code')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source)
      setCopyLabel('Copied')
    } catch {
      setCopyLabel('Copy unavailable')
    }
  }
  return (
    <div className="report-code">
      <div className="report-code-bar">
        <span>{language || 'Code'}</span>
        <button type="button" onClick={() => void copy()}>{copyLabel}</button>
      </div>
      <pre><code>{source}</code></pre>
    </div>
  )
}

function headingId(children: ReactNode, line?: number) {
  const title = typeof children === 'string' ? children : 'section'
  const slug = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  return `report-${slug || 'section'}-${line ?? 0}`
}

function ReportHeading({ level, id, children }: { level: 'h2' | 'h3'; id: string; children: ReactNode }) {
  const Tag = level
  return <Tag id={id}>{children}<a href={`#${id}`} className="report-heading-link" aria-label="Link to this section">#</a></Tag>
}

export function ReportMarkdown({ markdown }: { markdown: string }) {
  const components: Components = {
    h1: ({ node, children }) => <ReportHeading level="h2" id={headingId(children, node?.position?.start.line)}>{children}</ReportHeading>,
    h2: ({ node, children }) => <ReportHeading level="h2" id={headingId(children, node?.position?.start.line)}>{children}</ReportHeading>,
    h3: ({ node, children }) => <ReportHeading level="h3" id={headingId(children, node?.position?.start.line)}>{children}</ReportHeading>,
    table: ({ children }) => <div className="report-scroll" role="region" aria-label="Report table" tabIndex={0}><table>{children}</table></div>,
    img: ({ alt }) => alt ? <span>{alt}</span> : null,
    a: ({ href, children }) => {
      const source = href?.match(/^\.\/(.+)#L(\d+)(?:-L(\d+))?$/)
      if (source) {
        try {
          const filePath = decodeURIComponent(source[1])
          const line = Number(source[2])
          const endLine = Number(source[3] ?? line)
          if (filePath.split('/').every(part => part && part !== '.' && part !== '..') && /^\d+$/.test(source[2]) && Number.isSafeInteger(endLine) && line > 0 && endLine >= line) {
            return <Link className="report-source" to="/explorer" state={{ filePath, line, endLine }}>{children}</Link>
          }
        } catch { return <span>{children}</span> }
      }
      return href ? <a href={href}>{children}</a> : <span>{children}</span>
    },
    pre: ({ children }) => {
      if (!isValidElement<{ className?: string; children?: string }>(children) || typeof children.props.children !== 'string') return <pre>{children}</pre>
      const language = children.props.className?.match(/^language-([\w+-]+)/)?.[1] ?? ''
      const source = children.props.children.replace(/\n$/, '')
      return language.toLowerCase() === 'mermaid' ? <ReportDiagram source={source} /> : <ReportCode language={language} source={source} />
    },
  }
  return <article className="analysis-body"><ReactMarkdown remarkPlugins={plugins} skipHtml components={components}>{markdown}</ReactMarkdown></article>
}
