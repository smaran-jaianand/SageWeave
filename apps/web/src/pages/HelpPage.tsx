import { useState } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import { ResizableSidebar } from '@/components/ui/ResizablePanel'
import {  HelpCircle, ChevronDown, ChevronRight, Search, X,
  Mail, Book,
  AlertCircle,
} from 'lucide-react'

// ─── FAQs ─────────────────────────────────────────────────────────────────────
interface FAQ {
  id:       string
  category: string
  q:        string
  a:        React.ReactNode
}

const FAQS: FAQ[] = [
  {
    id: 'f1', category: 'Getting Started',
    q: 'Does SageWeave upload my code anywhere?',
    a: 'The index and retrieval run locally. A configured cloud provider can receive your prompt, chat context, and retrieved code needed to answer. Retrieval-only mode works without a model provider.',
  },
  {
    id: 'f2', category: 'Getting Started',
    q: 'What AI models does SageWeave support?',
    a: (
      <span>
        Cloud: <strong>Anthropic Claude</strong> (claude-sonnet-4-5 / claude-3-haiku) and <strong>OpenAI</strong> (gpt-4o / gpt-3.5-turbo).
        Local: any model available via <strong>Ollama</strong> — deepseek-coder, llama3, mistral, qwen2.5-coder, gemma3, and more.
        Configure your provider in <em>Settings → AI & Models</em>.
      </span>
    ),
  },
  {
    id: 'f3', category: 'Getting Started',
    q: 'How do I open a local project folder?',
    a: 'Choose Open Folder on the launch screen. If the native Windows picker is unavailable, paste an absolute folder path. Open File accepts a single UTF-8 text file.',
  },
  {
    id: 'f4', category: 'Explorer & Editor',
    q: 'The code editor doesn\'t highlight my language. What\'s supported?',
    a: 'The built-in highlighter supports TypeScript, JavaScript, JSON, and Markdown. Other file types are shown as plain text. Richer language support (Python, Rust, Go, etc.) is planned for a future release.',
  },
  {
    id: 'f5', category: 'Explorer & Editor',
    q: 'How do I use the "Explain" feature?',
    a: 'Select code in the editor, choose Simple, Balanced, Advanced, or Expert beside ✦ Explain, then click Explain. The Inspector runs the selected provider through local RAG and displays the provider/model used. You can change the level and rerun, or click "Open in Chat →" to continue on the Overview page.',
  },
  {
    id: 'f6', category: 'Explorer & Editor',
    q: 'Can I edit and save files?',
    a: 'Ctrl+S saves a draft in this browser. File tree edits are kept in the workspace. Disk files, Git changes, and backend indexes still reflect the actual project folder.',
  },
  {
    id: 'f7', category: 'AI & Models',
    q: 'How do I set up Ollama for local inference?',
    a: (
      <span>
        1. Download and install Ollama from <strong>ollama.com</strong>.<br />
        2. Run <code className="font-mono bg-paper-dim px-1">ollama pull deepseek-coder:latest</code> in your terminal.<br />
        3. Ollama starts a local API server on port 11434 automatically.<br />
        4. In SageWeave, go to <em>Settings → Local LLMs</em> — your model should appear with a recommendation score.
      </span>
    ),
  },
  {
    id: 'f8', category: 'AI & Models',
    q: 'Why is my API key not working?',
    a: 'Make sure you\'re entering the key correctly in Settings → AI & Models, and that it has the necessary permissions. Anthropic keys start with sk-ant-. OpenAI keys start with sk-. The browser stores the key locally. The local SageWeave API passes it to the configured provider when it makes a request.',
  },
  {
    id: 'f9', category: 'AI & Models',
    q: 'What does the recommendation score next to each local model mean?',
    a: 'The score (0–100%) rates each model\'s suitability for code understanding and explanation tasks, based on benchmark data and community feedback. Higher is better. "Best for code" models like deepseek-coder score 90%+. General-purpose models like llama3 typically score 70–85%.',
  },
  {
    id: 'f10', category: 'Analyses',
    q: 'How long does it take to generate an analysis?',
    a: 'Report timing depends on the amount of retrieved evidence and the selected provider. Report timings are available in History.',
  },
  {
    id: 'f11', category: 'Analyses',
    q: 'Can I export analyses?',
    a: 'Yes. Open any analysis and click the Export button in the top-right. The analysis is downloaded as a Markdown file, which you can paste into Notion, GitHub wikis, or any markdown-capable tool.',
  },
  {
    id: 'f12', category: 'Privacy & Data',
    q: 'Is my chat history stored anywhere?',
    a: 'Save Chat History controls new project chat storage. Saved chats live in the browser and generated answers and activity live in the project cache. Standalone Study topics keep their own local history.',
  },

]

const FAQ_CATEGORIES = ['All', ...Array.from(new Set(FAQS.map(f => f.category)))]

// ─── FAQ accordion item ───────────────────────────────────────────────────────
function FAQItem({ faq }: { faq: FAQ }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="border-b border-ink/10 last:border-0">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-start gap-3 py-4 px-0 text-left group"
      >
        <span className="mt-0.5 flex-shrink-0 text-ink-muted group-hover:text-ink transition-colors">
          {open ? <ChevronDown size={16} strokeWidth={1.8} /> : <ChevronRight size={16} strokeWidth={1.8} />}
        </span>
        <span className="font-body text-[15px] font-semibold text-ink leading-snug group-hover:text-ink transition-colors">
          {faq.q}
        </span>
      </button>
      {open && (
        <div className="pl-7 pr-2 pb-4 animate-fadein">
          <p className="font-body text-[14px] text-ink-muted leading-relaxed">{faq.a}</p>
        </div>
      )}
    </div>
  )
}

// ─── Contact form ─────────────────────────────────────────────────────────────
// ─── Support links ─────────────────────────────────────────────────────────────
const SUPPORT_LINKS = [
  { icon: <Book size={16} />,         label: 'Read the Docs',    sub: 'Full reference docs',     href: '/docs' },
  { icon: <AlertCircle size={16} />,   label: 'Report a Bug',    sub: 'GitHub Issues',           href: 'https://github.com/smaran-jaianand/SageWeave/issues' },
]

// ─── Main page ─────────────────────────────────────────────────────────────────
export function HelpPage() {
  const [search, setSearch]     = useState('')
  const [catFilter, setCatFilter] = useState('All')

  const q = search.toLowerCase()
  const visibleFaqs = FAQS.filter(f => {
    const matchSearch = !q || f.q.toLowerCase().includes(q) || String(f.a).toLowerCase().includes(q)
    const matchCat    = catFilter === 'All' || f.category === catFilter
    return matchSearch && matchCat
  })

  // Group by category
  const grouped: Record<string, FAQ[]> = {}
  for (const f of visibleFaqs) {
    ;(grouped[f.category] ??= []).push(f)
  }

  return (
    <AppShell topbarTitle="Help">
      <div className="flex h-full overflow-hidden">

        {/* ── Left sidebar ─────────────────────────────────────────── */}
        <ResizableSidebar side="left" defaultWidth={220} minWidth={160} maxWidth={320}>
          <div className="flex flex-col h-full overflow-hidden bg-paper">
            <div className="px-4 pt-5 pb-4 border-b border-ink/20 flex-shrink-0">
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink-muted mb-0.5">Support</p>
              <h1 className="font-heading font-bold text-[22px] leading-none text-ink">Help</h1>
            </div>

            {/* Nav */}
            <nav className="flex flex-col py-3 gap-0.5 flex-shrink-0 border-b border-ink/10">
              {[
                { id: 'faq',     icon: <HelpCircle size={13} />, label: 'FAQs' },
                { id: 'contact', icon: <Mail size={13} />,       label: 'Contact Us' },
              ].map(item => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 font-mono text-[11px] text-ink-dim hover:bg-paper-dim hover:text-ink transition-colors"
                >
                  <span className="text-ink-muted">{item.icon}</span>
                  {item.label}
                </a>
              ))}
            </nav>

            {/* Quick links */}
            <div className="flex-1 overflow-y-auto py-3">
              <p className="px-4 pb-2 font-mono text-[9px] uppercase tracking-widest text-ink-muted">Quick Links</p>
              {SUPPORT_LINKS.map(link => (
                <a
                  key={link.label}
                  href={link.href}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-paper-dim transition-colors group"
                >
                  <span className="text-ink-muted group-hover:text-ink transition-colors">{link.icon}</span>
                  <div>
                    <p className="font-mono text-[11px] text-ink-dim group-hover:text-ink transition-colors">{link.label}</p>
                    <p className="font-mono text-[9px] text-ink-muted">{link.sub}</p>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </ResizableSidebar>

        {/* ── Main content ──────────────────────────────────────────── */}
        <div className="flex-1 min-w-0 overflow-y-auto bg-paper-bright">
          <div className="max-w-3xl mx-auto px-8 py-8">

            {/* Hero */}
            <div className="mb-8">
              <div className="flex items-center gap-2 mb-3">
                <HelpCircle size={20} className="text-accent-yellow" />
                <p className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">Support Centre</p>
              </div>
              <h1 className="font-heading font-bold text-[40px] leading-tight text-ink mb-2">
                How can we help?
              </h1>
              <p className="font-body text-[15px] text-ink-muted">
                Search the FAQ below, or send us a message if you can't find your answer.
              </p>
            </div>

            {/* FAQ Search */}
            <section id="faq" className="scroll-mt-8">
              <div className="flex items-center gap-3 mb-5">
                <div className="flex-1 flex items-center gap-2 border-2 border-ink bg-paper px-4 py-2.5">
                  <Search size={14} className="text-ink-muted flex-shrink-0" />
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Search FAQs…"
                    className="flex-1 bg-transparent font-body text-[14px] text-ink outline-none placeholder:text-ink-muted"
                  />
                  {search && <button onClick={() => setSearch('')}><X size={13} className="text-ink-muted" /></button>}
                </div>
              </div>

              {/* Category chips */}
              <div className="flex flex-wrap gap-2 mb-6">
                {FAQ_CATEGORIES.map(cat => (
                  <button
                    key={cat}
                    onClick={() => setCatFilter(cat)}
                    className={`font-mono text-[10px] px-3 py-1.5 border transition-colors ${
                      catFilter === cat ? 'bg-ink text-paper-bright border-ink' : 'border-ink/30 text-ink-muted hover:border-ink hover:text-ink'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* FAQ groups */}
              {Object.keys(grouped).length === 0 ? (
                <div className="text-center py-12">
                  <p className="font-mono text-[12px] text-ink-muted">No FAQs match "{search}"</p>
                </div>
              ) : (
                Object.entries(grouped).map(([cat, faqs]) => (
                  <div key={cat} className="mb-8">
                    <h2 className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink-muted mb-3 border-b border-ink/20 pb-2">
                      {cat}
                    </h2>
                    <div>
                      {faqs.map(f => <FAQItem key={f.id} faq={f} />)}
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* Divider */}
            <div className="border-t-2 border-ink my-10" />

            {/* Contact form */}
            <section id="contact" className="scroll-mt-8">
              <div className="flex items-center gap-3 mb-6">
                <Mail size={20} className="text-accent-yellow" />
                <h2 className="font-heading font-bold text-[28px] text-ink">Contact Us</h2>
              </div>
              <p className="font-body text-[14px] text-ink-muted mb-6">
                Use the GitHub issue tracker for bugs and suggestions. Project files and private logs stay on your device unless you choose to share them.
              </p>
              <a className="btn btn-primary" href="https://github.com/smaran-jaianand/SageWeave/issues">Open GitHub Issues</a>
            </section>

          </div>
        </div>
      </div>
    </AppShell>
  )
}
