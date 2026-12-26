import { useState } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import { ResizableSidebar } from '@/components/ui/ResizablePanel'
import {  Search, X,
  FileText, Code2, Zap, Layers, GitBranch,
  Copy, Check,
} from 'lucide-react'

// ─── Data ─────────────────────────────────────────────────────────────────────
interface DocSection {
  id:       string
  title:    string
  body:     React.ReactNode
}

interface DocPage {
  id:       string
  category: string
  title:    string
  icon:     React.ReactNode
  badge?:   string
  sections: DocSection[]
}

const DOCS: DocPage[] = [
  {
    id: 'getting-started',
    category: 'Getting Started',
    title: 'Quick Start',
    icon: <Zap size={14} />,
    badge: 'New',
    sections: [
      {
        id: 'overview', title: 'What is SageWeave?',
        body: (
          <div className="space-y-4">
            <p className="font-body text-[15px] text-ink-dim leading-relaxed">
              SageWeave is an AI-powered code learning assistant. Point it at any codebase
              and it will explain architecture, flag issues, generate graphs, and guide you
              through unfamiliar code — at whatever depth you need.
            </p>
            <div className="grid grid-cols-3 gap-3">
              {[
                { icon: <MessageSquareIcon />, title: 'Chat',     desc: 'Ask anything about your code in natural language.' },
                { icon: <Layers size={16} />, title: 'Analyses', desc: 'Generate structured architecture, security, and quality reports.' },
                { icon: <GitBranch size={16} />, title: 'Graph', desc: 'Visualise dependency and call graphs interactively.' },
              ].map(f => (
                <div key={f.title} className="border-2 border-ink p-3">
                  <div className="text-accent-yellow mb-2">{f.icon}</div>
                  <p className="font-mono text-[11px] font-bold text-ink mb-1">{f.title}</p>
                  <p className="font-body text-[12px] text-ink-muted leading-snug">{f.desc}</p>
                </div>
              ))}
            </div>
          </div>
        ),
      },
      {
        id: 'first-steps', title: '3-Minute Setup',
        body: (
          <div className="space-y-4">
            <ol className="space-y-4">
              {[
                { n: '01', title: 'Open a project folder', desc: 'Choose Open Folder on the launch screen. SageWeave indexes files locally and only sends retrieved context to a configured provider when you request a generated answer.' },
                { n: '02', title: 'Configure a model',     desc: 'Go to Settings → AI & Models and enter your Anthropic or OpenAI API key. Alternatively, install Ollama locally and your models appear automatically under Local LLMs.' },
                { n: '03', title: 'Start chatting',        desc: 'Return to the Overview page. Type any question about your codebase and hit Enter. Your chat history is saved locally between sessions.' },
              ].map(s => (
                <li key={s.n} className="flex gap-4">
                  <span className="font-mono font-bold text-[28px] text-ink-muted/30 leading-none flex-shrink-0 w-10">{s.n}</span>
                  <div>
                    <p className="font-mono text-[13px] font-bold text-ink mb-1">{s.title}</p>
                    <p className="font-body text-[13px] text-ink-muted leading-relaxed">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ),
      },
    ],
  },
  {
    id: 'explorer',
    category: 'Features',
    title: 'Explorer & Code Editor',
    icon: <Code2 size={14} />,
    sections: [
      {
        id: 'layout', title: 'Layout & Panels',
        body: (
          <div className="space-y-3">
            <p className="font-body text-[15px] text-ink-dim leading-relaxed">
              The Explorer is a 3-column layout: file tree (left), code editor (centre), and inspector (right).
              All three panels are resizable by dragging their dividers. The terminal at the bottom is also resizable.
            </p>
            <div className="border-2 border-ink bg-paper-dim p-4 font-mono text-[12px] text-ink-dim space-y-1">
              <p>┌─────────┬────────────────────┬────────────┐</p>
              <p>│ FileTree│   Code Editor      │ Inspector  │</p>
              <p>│         │                    │            │</p>
              <p>├─────────┴────────────────────┴────────────┤</p>
              <p>│                 Terminal                   │</p>
              <p>└────────────────────────────────────────────┘</p>
            </div>
          </div>
        ),
      },
      {
        id: 'ai-explain', title: 'AI Code Explanation',
        body: (
          <div className="space-y-4">
            <p className="font-body text-[15px] text-ink-dim leading-relaxed">
              Select any code in the editor — a floating <strong>✦ Explain</strong> button appears near your cursor.
              Choose the explanation level, then click it to run the configured provider through the local RAG backend. The Inspector shows the provider and model that produced the answer.
            </p>
            <div className="border-2 border-ink/30 p-4 bg-[#F0F4FF] space-y-2">
              <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#0055FF]">Flow</p>
              <div className="flex items-center gap-2 font-mono text-[11px] text-ink flex-wrap">
                {['Select code', '→', 'Click ✦ Explain', '→', 'AI panel opens in Inspector', '→', 'Open in Chat →'].map((s, i) => (
                  <span key={i} className={s === '→' ? 'text-ink-muted' : 'font-semibold'}>{s}</span>
                ))}
              </div>
            </div>
          </div>
        ),
      },
    ],
  },
  {
    id: 'analyses-doc',
    category: 'Features',
    title: 'Analyses',
    icon: <Layers size={14} />,
    sections: [
      {
        id: 'types', title: 'Analysis Types',
        body: (
          <div className="space-y-3">
            <p className="font-body text-[15px] text-ink-dim leading-relaxed">
              SageWeave supports seven analysis types. Each generates a structured document you can read, share, or export.
            </p>
            <div className="border-2 border-ink overflow-hidden">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b-2 border-ink bg-paper-dim">
                    <th className="font-mono text-[10px] uppercase tracking-widest px-4 py-2.5 text-ink-muted">Type</th>
                    <th className="font-mono text-[10px] uppercase tracking-widest px-4 py-2.5 text-ink-muted">Best For</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {[
                    ['Architecture Breakdown', 'Understanding system design, data flow, component relationships'],
                    ['Performance Analysis',   'Finding bottlenecks, render issues, algorithmic complexity'],
                    ['Security Review',        'XSS, injection, auth flaws, sensitive data exposure'],
                    ['Code Quality',           'Dead code, complexity, naming, duplication, coverage gaps'],
                    ['Dependency Analysis',    'Circular deps, version conflicts, unused packages'],
                    ['Documentation',          'Auto-generating JSDoc, README sections, API references'],
                  ].map(([type, desc]) => (
                    <tr key={type}>
                      <td className="px-4 py-2.5 font-mono text-[11px] font-bold text-ink whitespace-nowrap">{type}</td>
                      <td className="px-4 py-2.5 font-body text-[12px] text-ink-dim">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ),
      },
    ],
  },
  {
    id: 'settings-doc',
    category: 'Configuration',
    title: 'Settings Reference',
    icon: <SettingsIcon />,
    sections: [
      {
        id: 'providers', title: 'AI Providers',
        body: (
          <div className="space-y-4">
            <p className="font-body text-[15px] text-ink-dim leading-relaxed">
              SageWeave supports cloud and local models. Configure them under <strong>Settings → AI & Models</strong>.
            </p>
            <div className="space-y-2">
              {[
                { name: 'Anthropic Claude', key: 'ANTHROPIC_API_KEY', model: 'claude-sonnet-4-5', note: 'Best overall quality for code explanation.' },
                { name: 'OpenAI',           key: 'OPENAI_API_KEY',    model: 'gpt-4o',            note: 'Strong at code generation and analysis.' },
                { name: 'Ollama (local)',   key: 'None required',     model: 'deepseek-coder etc', note: 'Fully private, runs on your machine.' },
              ].map(p => (
                <div key={p.name} className="border border-ink/20 p-3 bg-paper-bright">
                  <div className="flex items-center justify-between mb-1">
                    <p className="font-mono text-[12px] font-bold text-ink">{p.name}</p>
                    <code className="font-mono text-[10px] bg-paper-dim px-1.5 py-0.5 text-ink-muted">{p.model}</code>
                  </div>
                  <p className="font-mono text-[10px] text-ink-muted">API Key: <span className="text-ink">{p.key}</span></p>
                  <p className="font-body text-[12px] text-ink-muted mt-1">{p.note}</p>
                </div>
              ))}
            </div>
          </div>
        ),
      },
      {
        id: 'local-llms-doc', title: 'Using Ollama (Local LLMs)',
        body: (
          <div className="space-y-3">
            <div className="border-2 border-[#4EC9B0] bg-[#4EC9B0]/10 p-4">
              <p className="font-mono text-[11px] font-bold text-ink mb-1">Ollama runs locally — zero latency, zero API cost.</p>
              <p className="font-body text-[12px] text-ink-muted">Install from <span className="font-mono underline">ollama.com</span>, then pull a model:</p>
            </div>
            <CopyBlock code="ollama pull deepseek-coder:latest" />
            <p className="font-body text-[13px] text-ink-muted">
              Once Ollama is running, go to <strong>Settings → Local LLMs</strong> — your models appear automatically with recommendation scores.
            </p>
          </div>
        ),
      },
    ],
  },
  {
    id: 'keyboard',
    category: 'Reference',
    title: 'Keyboard Shortcuts',
    icon: <KeyboardIcon />,
    sections: [
      {
        id: 'shortcuts', title: 'All Shortcuts',
        body: (
          <div className="space-y-2">
            {[
              { section: 'Navigation',     items: [['Ctrl+1', 'Overview'], ['Ctrl+2', 'Explorer'], ['Ctrl+3', 'Graph'], ['Ctrl+K', 'Search files and symbols']] },
              { section: 'Explorer',       items: [['Ctrl+S', 'Save browser draft'], ['Ctrl+F', 'Find in file'], ['Escape', 'Dismiss hint/search']] },
              { section: 'AI Explain',     items: [['Select + Click ✦', 'Trigger explanation'], ['Open in Chat →', 'Escalate to chat']] },
              { section: 'Chat / Overview',items: [['Enter', 'Send message'], ['Shift+Enter', 'New line'], ['Escape', 'Cancel streaming']] },
            ].map(g => (
              <div key={g.section}>
                <p className="font-mono text-[10px] uppercase tracking-widest text-ink-muted mt-4 mb-2">{g.section}</p>
                <div className="space-y-1.5">
                  {g.items.map(([key, desc]) => (
                    <div key={key} className="flex items-center justify-between">
                      <span className="font-body text-[13px] text-ink-dim">{desc}</span>
                      <kbd className="font-mono text-[10px] px-2 py-0.5 border border-ink/40 bg-paper-dim text-ink">{key}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ),
      },
    ],
  },
]

// ─── Inline icon helpers (avoid lucide ones that don't exist) ─────────────────
function MessageSquareIcon() { return <FileText size={16} /> }
function SettingsIcon()       { return <Layers size={14} /> }
function KeyboardIcon()       { return <FileText size={14} /> }

function CopyBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-0 border-2 border-ink bg-[#1E1E1E] overflow-hidden">
      <code className="flex-1 font-mono text-[12px] text-[#D4D4D4] px-4 py-2.5">{code}</code>
      <button
        onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
        className="px-3 py-2.5 border-l border-[#444] text-ink-muted hover:text-white hover:bg-[#333] transition-colors flex-shrink-0"
      >
        {copied ? <Check size={12} className="text-[#4EC9B0]" /> : <Copy size={12} />}
      </button>
    </div>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export function DocsPage() {
  const [search, setSearch]       = useState('')
  const [activePage, setActivePage] = useState('getting-started')
  const [activeSection, setSection] = useState('overview')

  const q = search.toLowerCase()
  const page = DOCS.find(d => d.id === activePage) ?? DOCS[0]
  const section = page.sections.find(s => s.id === activeSection) ?? page.sections[0]

  // Group docs by category for the sidebar
  const categories: Record<string, DocPage[]> = {}
  for (const d of DOCS) {
    if (q && !d.title.toLowerCase().includes(q) && !d.sections.some(s => s.title.toLowerCase().includes(q))) continue
    ;(categories[d.category] ??= []).push(d)
  }

  return (
    <AppShell topbarTitle="Docs">
      <div className="flex h-full overflow-hidden">

        {/* ── Left nav (resizable) ──────────────────────────────────── */}
        <ResizableSidebar side="left" defaultWidth={240} minWidth={180} maxWidth={360}>
          <div className="flex flex-col h-full overflow-hidden bg-paper">
            <div className="px-4 pt-5 pb-3 border-b border-ink/20 flex-shrink-0">
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink-muted mb-0.5">Documentation</p>
              <h1 className="font-heading font-bold text-[22px] leading-none text-ink">Docs</h1>
            </div>

            {/* Search */}
            <div className="px-3 py-2.5 border-b border-ink/10 flex-shrink-0">
              <div className="flex items-center gap-2 border border-ink/30 bg-paper-bright px-2.5 py-1.5">
                <Search size={11} className="text-ink-muted flex-shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search docs…"
                  className="flex-1 bg-transparent font-body text-[12px] text-ink outline-none placeholder:text-ink-muted"
                />
                {search && <button onClick={() => setSearch('')}><X size={10} className="text-ink-muted" /></button>}
              </div>
            </div>

            {/* Nav tree */}
            <nav className="flex-1 overflow-y-auto py-2">
              {Object.entries(categories).map(([cat, pages]) => (
                <div key={cat}>
                  <p className="px-4 pt-3 pb-1 font-mono text-[9px] uppercase tracking-widest text-ink-muted">{cat}</p>
                  {pages.map(p => (
                    <button
                      key={p.id}
                      onClick={() => { setActivePage(p.id); setSection(p.sections[0].id) }}
                      className={`
                        w-full flex items-center gap-2.5 px-4 py-2.5 text-left border-l-2 transition-all
                        ${activePage === p.id
                          ? 'border-l-ink bg-ink text-paper-bright font-semibold'
                          : 'border-l-transparent text-ink-dim hover:bg-paper-dim hover:text-ink'
                        }
                      `}
                    >
                      <span className={activePage === p.id ? 'text-accent-yellow' : 'text-ink-muted'}>{p.icon}</span>
                      <span className="font-mono text-[11px] flex-1 text-left">{p.title}</span>
                      {p.badge && (
                        <span className="font-mono text-[8px] px-1.5 py-0.5 bg-accent-yellow text-ink font-bold uppercase">
                          {p.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
          </div>
        </ResizableSidebar>

        {/* ── Main doc content ─────────────────────────────────────── */}
        <div className="flex-1 min-w-0 flex overflow-hidden bg-paper-bright">

          {/* Section list */}
          <div className="w-[180px] flex-shrink-0 border-r border-ink/20 overflow-y-auto py-3">
            <p className="px-4 pb-2 font-mono text-[9px] uppercase tracking-widest text-ink-muted border-b border-ink/10 mb-2">
              On this page
            </p>
            {page.sections.map(s => (
              <button
                key={s.id}
                onClick={() => setSection(s.id)}
                className={`
                  w-full text-left px-4 py-2 font-mono text-[11px] border-l-2 transition-all
                  ${activeSection === s.id
                    ? 'border-l-ink text-ink font-semibold bg-paper-dim'
                    : 'border-l-transparent text-ink-muted hover:text-ink hover:border-l-ink/30'
                  }
                `}
              >
                {s.title}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto px-10 py-8 max-w-3xl">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-accent-yellow">{page.icon}</span>
              <p className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">{page.category}</p>
            </div>
            <h1 className="font-heading font-bold text-[36px] leading-tight text-ink mb-2">{page.title}</h1>
            <hr className="border-ink/20 mb-6" />

            <h2 className="font-heading font-bold text-[22px] text-ink mb-4">{section.title}</h2>
            {section.body}
          </div>
        </div>
      </div>
    </AppShell>
  )
}
