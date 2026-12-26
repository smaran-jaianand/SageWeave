import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, Cable, ChevronDown, CircuitBoard, Download, FolderOpen, Play, Radio, RefreshCw, Search, Square, X } from 'lucide-react'
import { AppShell } from '@/components/layout/AppShell'
import { ResizableBottomPanel, ResizableSidebar } from '@/components/ui/ResizablePanel'
import { useProject } from '@/context/ProjectContext'
import { useDemoMode } from '@/context/DemoModeContext'
import {
  discoverElectronicsProjects, downloadElectronicsVcd, getElectronicsProject, getElectronicsTelemetry,
  getSimulationStatus, startElectronicsSimulation, stopElectronicsSimulation,
  type ElectronicsComponent, type ElectronicsProject, type ElectronicsReading, type ElectronicsSummary, type SimulationStatus,
} from '@/services/electronics/electronicsClient'

type Tab = 'circuit' | 'protocol' | 'simulation' | 'monitor'
type InspectorDock = 'right' | 'bottom' | 'closed'
const DEMO: ElectronicsProject = {
  path: '.', name: 'Sample ESP32 circuit', hasDiagram: true, hasConfig: true, firmware: 'firmware.bin', vcdFile: 'wokwi.vcd',
  sourceFiles: ['sketch.ino'],
  components: [
    { id: 'esp32', type: 'wokwi-esp32-devkit-v1', attrs: {}, protocol: 'GPIO', suggestions: [] },
    { id: 'bme280', type: 'wokwi-bme280', attrs: {}, protocol: 'I²C', suggestions: [{ file: 'sketch.ino', line: 12, evidence: 'bme.begin(0x76);', confirmed: false }] },
    { id: 'led1', type: 'wokwi-led', attrs: {}, protocol: 'GPIO', suggestions: [{ file: 'sketch.ino', line: 25, evidence: 'digitalWrite(LED_PIN, HIGH);', confirmed: false }] },
  ],
  connections: [
    { from: 'esp32:21', to: 'bme280:SDA', color: null }, { from: 'esp32:22', to: 'bme280:SCL', color: null },
    { from: 'esp32:2', to: 'led1:A', color: null },
  ],
}
const DEMO_READINGS: ElectronicsReading[] = [
  { sourceId: 'bme280', signal: 'temperature', value: 24.8, unit: '°C', timestamp: 0, mode: 'simulation', quality: 'sample' },
  { sourceId: 'bme280', signal: 'humidity', value: 48, unit: '%', timestamp: 0, mode: 'simulation', quality: 'sample' },
]
const STOPPED: SimulationStatus = { state: 'stopped', startedAt: null, serial: '', error: null, exitCode: null, mode: 'simulation' }
const TABS: Array<{ id: Tab; label: string; icon: typeof CircuitBoard }> = [
  { id: 'circuit', label: 'Circuit', icon: CircuitBoard }, { id: 'protocol', label: 'Data Flow', icon: Cable },
  { id: 'simulation', label: 'Simulation', icon: Play }, { id: 'monitor', label: 'Monitor', icon: Activity },
]

function label(type: string) { return type.replace(/^wokwi-/, '').replaceAll('-', ' ') }
function PanelHead({ title, detail }: { title: string; detail?: string }) {
  return <div className="border-b border-ink/20 px-4 py-3"><h2 className="font-heading text-base font-bold">{title}</h2>{detail && <p className="mt-1 font-mono text-[9px] text-ink-muted">{detail}</p>}</div>
}
function CircuitView({ data, selectedId, select }: { data: ElectronicsProject; selectedId: string | null; select: (id: string) => void }) {
  const shown = data.components.slice(0, 32)
  const positions = new Map(shown.map((part, index) => [part.id, { x: 135 + (index % 4) * 220, y: 90 + Math.floor(index / 4) * 130 }]))
  const height = Math.max(250, Math.ceil(shown.length / 4) * 130 + 45)
  return <div className="overflow-auto p-4">
    <div className="mb-4 flex flex-wrap gap-3 font-mono text-[10px] text-ink-muted"><span>{data.components.length} components</span><span>{data.connections.length} wires</span><span>{data.firmware ?? 'Firmware: NULL'}</span></div>
    {shown.length ? <svg viewBox={`0 0 920 ${height}`} className="min-w-[640px] w-full border border-ink/20 bg-paper" role="img" aria-label="Circuit component and connection graph">
      {data.connections.map((wire, index) => {
        const from = positions.get(wire.from.split(':')[0]), to = positions.get(wire.to.split(':')[0])
        return from && to ? <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#5d6b7a" strokeWidth="2" opacity=".6" /> : null
      })}
      {shown.map(part => {
        const p = positions.get(part.id)!
        return <g key={part.id} onClick={() => select(part.id)} className="cursor-pointer">
          <rect x={p.x - 83} y={p.y - 33} width="166" height="66" fill={part.id === selectedId ? '#facc15' : '#faf9f6'} stroke="#222" strokeWidth={part.id === selectedId ? 3 : 1.5} />
          <text x={p.x} y={p.y - 4} textAnchor="middle" fontSize="13" fontWeight="bold" fill="#222">{part.id.slice(0, 20)}</text>
          <text x={p.x} y={p.y + 16} textAnchor="middle" fontSize="10" fill="#64748b">{label(part.type).slice(0, 24)}</text>
        </g>
      })}
    </svg> : <p className="border border-dashed border-ink/30 p-8 text-center text-sm text-ink-muted">No components in diagram.json.</p>}
    {data.components.length > shown.length && <p className="mt-2 font-mono text-[10px] text-ink-muted">Showing the first 32 components in the graph. All components remain available in the list.</p>}
    <h3 className="mt-6 font-mono text-[10px] font-bold uppercase tracking-wider">Connections</h3>
    <div className="mt-2 grid gap-2 md:grid-cols-2">{data.connections.map((wire, index) => <button key={index} onClick={() => select(wire.from.split(':')[0])} className="border border-ink/20 bg-paper-bright p-2 text-left font-mono text-[10px] hover:border-ink">{wire.from} <span className="text-accent-blue">→</span> {wire.to}</button>)}</div>
  </div>
}

export function ElectronicsPage() {
  const navigate = useNavigate()
  const { project } = useProject()
  const { enabled: demoMode } = useDemoMode()
  const rootPath = project?.type === 'folder' ? project.path : null
  const [projects, setProjects] = useState<ElectronicsSummary[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [data, setData] = useState<ElectronicsProject | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('circuit')
  const [dock, setDock] = useState<InspectorDock>('right')
  const [status, setStatus] = useState<SimulationStatus>(STOPPED)
  const [readings, setReadings] = useState<ElectronicsReading[]>([])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const refreshProjects = useCallback(async () => {
    if (!rootPath) { setProjects([]); setSelectedPath(null); return }
    setLoading(true)
    try {
      const found = await discoverElectronicsProjects(rootPath)
      setProjects(found)
      setSelectedPath(current => found.some(item => item.path === current) ? current : found[0]?.path ?? null)
      setError(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not scan project.'); setProjects([]) }
    finally { setLoading(false) }
  }, [rootPath])
  useEffect(() => { void refreshProjects() }, [refreshProjects])
  useEffect(() => {
    if (!rootPath || !selectedPath) { setData(null); setReadings([]); setStatus(STOPPED); return }
    let active = true
    setData(null)
    void getElectronicsProject(rootPath, selectedPath).then(next => { if (active) { setData(next); setSelectedId(next.components[0]?.id ?? null); setError(null) } }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load circuit.') })
    const poll = () => Promise.all([getSimulationStatus(rootPath, selectedPath), getElectronicsTelemetry(rootPath, selectedPath)]).then(([nextStatus, nextReadings]) => { if (active) { setStatus(nextStatus); setReadings(nextReadings) } }).catch(() => undefined)
    void poll()
    const timer = window.setInterval(() => { void poll() }, 1500)
    return () => { active = false; window.clearInterval(timer) }
  }, [rootPath, selectedPath])

  const displayed = demoMode ? DEMO : data
  const shownReadings = demoMode ? DEMO_READINGS : readings
  const selected = displayed?.components.find(part => part.id === selectedId) ?? displayed?.components[0] ?? null
  const filtered = displayed?.components.filter(part => `${part.id} ${part.type}`.toLowerCase().includes(search.toLowerCase())) ?? []
  const wires = selected ? displayed?.connections.filter(wire => wire.from.startsWith(selected.id + ':') || wire.to.startsWith(selected.id + ':')) ?? [] : []
  const latest = useMemo(() => [...shownReadings].reverse().filter((reading, index, array) => array.findIndex(item => item.sourceId === reading.sourceId && item.signal === reading.signal) === index), [shownReadings])

  const simulationAction = async (action: 'start' | 'stop') => {
    if (!rootPath || !selectedPath || demoMode) return
    setBusy(true); setError(null)
    try { setStatus(await (action === 'start' ? startElectronicsSimulation(rootPath, selectedPath) : stopElectronicsSimulation(rootPath, selectedPath))) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Simulation action failed.') }
    finally { setBusy(false) }
  }
  const explain = (component: ElectronicsComponent) => {
    localStorage.setItem('analysis-prefill', JSON.stringify({ type: 'documentation', prompt: `Explain how ${component.id} (${component.type}) works, its ${component.protocol ?? 'unknown'} connection, and how its data is read and processed in ${selectedPath}. Cite relevant source files and distinguish inferred connections.` }))
    navigate('/analyses')
  }
  const inspector = selected && displayed ? <div className="h-full overflow-y-auto bg-paper-bright"><PanelHead title={selected.id} detail={label(selected.type)} /><div className="space-y-5 p-4 text-sm">
    <div><p className="font-mono text-[9px] uppercase text-ink-muted">Detected protocol</p><p className="mt-1 font-bold">{selected.protocol ?? 'NULL'}</p><p className="mt-1 text-[10px] text-ink-muted">Inferred from diagram pins; verify against firmware.</p></div>
    <div><p className="font-mono text-[9px] uppercase text-ink-muted">Connected pins</p>{wires.length ? wires.map((wire, index) => <p key={index} className="mt-2 border-l-2 border-accent-blue pl-2 font-mono text-[10px]">{wire.from} → {wire.to}</p>) : <p className="mt-1 font-mono text-xs text-ink-muted">NULL</p>}</div>
    <div><p className="font-mono text-[9px] uppercase text-ink-muted">Firmware matches · suggestions</p>{selected.suggestions.length ? selected.suggestions.map((item, index) => <button key={index} onClick={() => navigate('/explorer', { state: { filePath: selectedPath === '.' ? item.file : `${selectedPath}/${item.file}` } })} className="mt-2 block w-full border border-ink/20 p-2 text-left hover:border-ink"><strong className="font-mono text-[10px] text-accent-blue">{item.file}:{item.line}</strong><code className="mt-1 block break-all text-[9px]">{item.evidence}</code></button>) : <p className="mt-1 font-mono text-xs text-ink-muted">NULL</p>}</div>
    {!demoMode && <button onClick={() => explain(selected)} className="btn btn-primary text-[10px]">Explain with project context</button>}
  </div></div> : <div className="p-5 font-mono text-xs text-ink-muted">Select a component to inspect its connections and code.</div>

  return <AppShell topbarTitle="Electronics"><div className="flex h-full min-w-0 flex-col bg-paper">
    <header className="flex flex-wrap items-center gap-3 border-b-2 border-ink px-5 py-3"><span className="grid h-9 w-9 place-items-center border-2 border-ink bg-accent-yellow"><CircuitBoard size={19} /></span><div className="min-w-0 flex-1"><h1 className="font-heading text-xl font-bold">Electronics</h1><p className="font-mono text-[9px] text-ink-muted">Circuit → firmware → protocol → reading</p></div><span className={`border px-2 py-1 font-mono text-[9px] font-bold uppercase ${demoMode ? 'border-accent-yellow bg-accent-yellow/20' : 'border-ink/30'}`}>{demoMode ? 'Demo · simulated' : 'Project data'}</span><button onClick={() => void refreshProjects()} disabled={!rootPath || loading} className="btn btn-outline text-[10px]"><RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh</button><label className="flex items-center gap-2 border border-ink px-2 py-1 font-mono text-[10px]">Inspector <select value={dock} onChange={event => setDock(event.target.value as InspectorDock)} className="bg-transparent"><option value="right">Right</option><option value="bottom">Bottom</option><option value="closed">Hidden</option></select><ChevronDown size={11} /></label></header>
    {error && <div className="flex items-center justify-between border-b border-accent-red bg-accent-red/10 px-5 py-2 text-xs text-accent-red"><span>{error}</span><button onClick={() => setError(null)}><X size={13} /></button></div>}
    {!displayed ? <div className="grid flex-1 place-items-center overflow-auto p-6"><div className="max-w-lg border-2 border-dashed border-ink/30 bg-paper-bright p-8 text-center"><CircuitBoard size={32} className="mx-auto text-ink-muted" /><h2 className="mt-4 font-heading text-xl font-bold">No electronics project found</h2><p className="mt-2 text-sm text-ink-muted">Add wokwi.toml and diagram.json to a folder in the selected project, then refresh. No circuit or readings are inferred without files.</p><p className="mt-4 font-mono text-lg font-bold">NULL</p><p className="mt-4 font-mono text-[10px] text-ink-muted">{rootPath ?? 'Open a local project folder to scan for circuits.'}</p></div></div> : <>
      <div className="flex min-h-0 flex-1">
        <ResizableSidebar side="left" defaultWidth={260} minWidth={175} maxWidth={410} className="hidden border-r border-ink bg-paper-bright md:flex"><PanelHead title="Circuits & components" detail={demoMode ? 'Clearly labelled sample project' : `${projects.length} detected project(s)`} /><div className="min-h-0 overflow-y-auto p-3">{!demoMode && <select value={selectedPath ?? ''} onChange={event => setSelectedPath(event.target.value)} className="mb-3 w-full border border-ink bg-paper p-2 font-mono text-[10px]">{projects.map(item => <option key={item.path} value={item.path}>{item.path}</option>)}</select>}<label className="flex items-center gap-2 border border-ink/30 px-2 py-1"><Search size={12} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find component" className="w-full bg-transparent text-xs outline-none" /></label><div className="mt-3 space-y-1">{filtered.map(part => <button key={part.id} onClick={() => { setSelectedId(part.id); if (dock === 'closed') setDock('right') }} className={`w-full border px-2 py-2 text-left text-xs ${selected?.id === part.id ? 'border-ink bg-accent-yellow/30' : 'border-transparent hover:border-ink/30'}`}><span className="block font-mono font-bold">{part.id}</span><span className="text-[10px] text-ink-muted">{label(part.type)}</span></button>)}</div></div></ResizableSidebar>
        <div className="flex min-w-0 flex-1 flex-col"><div className="flex shrink-0 overflow-x-auto border-b border-ink bg-paper-dim">{TABS.map(item => <button key={item.id} onClick={() => setTab(item.id)} className={`flex items-center gap-2 border-r border-ink px-4 py-3 font-mono text-[10px] font-bold uppercase ${tab === item.id ? 'bg-paper-bright' : 'text-ink-muted hover:bg-paper-bright/60'}`}><item.icon size={13} />{item.label}</button>)}</div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'circuit' && <CircuitView data={displayed} selectedId={selected?.id ?? null} select={setSelectedId} />}
            {tab === 'protocol' && <div className="p-5"><PanelHead title="Protocol & data flow" detail="Connections come from diagram.json; source matches are suggestions." /><div className="mt-4 grid gap-3 lg:grid-cols-2">{displayed.components.map(part => <button key={part.id} onClick={() => setSelectedId(part.id)} className="border border-ink bg-paper-bright p-4 text-left hover:shadow-hard-sm"><p className="font-mono text-[10px] font-bold">{part.id} · {part.protocol ?? 'protocol NULL'}</p><p className="mt-3 text-xs">{label(part.type)} <span className="text-accent-blue">→</span> {part.protocol ?? 'unknown link'} <span className="text-accent-blue">→</span> {part.suggestions[0]?.file ?? 'firmware link NULL'} <span className="text-accent-blue">→</span> SageWeave</p><p className="mt-2 font-mono text-[9px] text-ink-muted">{part.suggestions.length ? `${part.suggestions.length} suggested source matches` : 'No matching source lines found'}</p></button>)}</div></div>}
            {tab === 'simulation' && <div className="p-5"><PanelHead title="Wokwi simulation" detail="Only the local simulator is controlled. Physical hardware is never commanded." /><div className="mt-4 flex flex-wrap items-center gap-3"><span className="border border-ink px-3 py-2 font-mono text-[10px] uppercase">State: {demoMode ? 'sample' : status.state}</span><button disabled={busy || demoMode || !displayed.hasConfig || !displayed.hasDiagram || status.state === 'running'} onClick={() => void simulationAction('start')} className="btn btn-primary text-[10px] disabled:opacity-40"><Play size={12} /> Start</button><button disabled={busy || demoMode || status.state !== 'running'} onClick={() => void simulationAction('stop')} className="btn btn-outline text-[10px] disabled:opacity-40"><Square size={12} /> Stop</button><button disabled={demoMode} onClick={() => rootPath && selectedPath && void downloadElectronicsVcd(rootPath, selectedPath).catch(reason => setError(reason.message))} className="btn btn-outline text-[10px] disabled:opacity-40"><Download size={12} /> VCD capture</button></div><p className="mt-4 font-mono text-[10px] text-ink-muted">Requires Wokwi CLI and a WOKWI_CLI_TOKEN in the local server environment. Build firmware before starting. The CLI does not expose pause or pin-read controls in this integration.</p>{status.error && <p className="mt-3 text-xs text-accent-red">{status.error}</p>}<div className="mt-5 border-2 border-ink bg-ink p-4 text-paper-bright"><p className="font-mono text-[9px] uppercase text-accent-yellow">Serial / simulator output · simulated</p><pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{demoMode ? 'Sample simulation. No CLI session is running.' : status.serial || 'NULL — start a simulation to capture output.'}</pre></div></div>}
            {tab === 'monitor' && <div className="p-5"><PanelHead title="Telemetry monitor" detail={demoMode ? 'Sample readings · simulated' : 'Readings supplied by local REST ingestion; no source is connected automatically.'} /><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{latest.length ? latest.map(item => <div key={`${item.sourceId}:${item.signal}`} className="border-2 border-ink bg-paper-bright p-4"><div className="flex justify-between gap-3"><Radio size={15} className="text-accent-blue" /><span className="font-mono text-[8px] uppercase text-ink-muted">{item.mode === 'simulation' ? 'Simulated' : 'External ingest'}</span></div><p className="mt-4 font-mono text-[10px]">{item.sourceId} / {item.signal}</p><p className="mt-1 font-heading text-2xl font-bold">{String(item.value)} {item.unit ?? ''}</p><p className="mt-2 font-mono text-[9px] text-ink-muted">{item.timestamp ? new Date(item.timestamp).toLocaleString() : 'Sample value'} · {item.quality}</p></div>) : <div className="col-span-full border-2 border-dashed border-ink/30 bg-paper-bright p-10 text-center"><p className="font-heading text-2xl font-bold">NULL</p><p className="mt-2 text-xs text-ink-muted">No telemetry has been received for this circuit.</p></div>}</div><div className="mt-6 border border-ink/30 bg-paper-bright p-4"><h3 className="font-mono text-[10px] font-bold uppercase">Connect a local source</h3><p className="mt-2 text-xs text-ink-muted">POST readings to <code>/api/electronics/telemetry</code> with the selected rootPath, projectPath, and a reading containing sourceId, signal, value, and optional unit. The API records receive time but cannot verify the physical origin.</p><p className="mt-2 font-mono text-[9px] text-ink-muted">Active circuit: {selectedPath ?? 'NULL'}</p></div></div>}
          </div>
          {dock === 'bottom' && <ResizableBottomPanel defaultHeight={240} minHeight={130} maxHeight={480} className="bg-paper-bright">{inspector}</ResizableBottomPanel>}
        </div>
        {dock === 'right' && <ResizableSidebar side="right" defaultWidth={300} minWidth={205} maxWidth={500} className="hidden border-l border-ink lg:flex">{inspector}</ResizableSidebar>}
      </div>
      {dock === 'right' && <div className="max-h-56 overflow-y-auto border-t-2 border-ink lg:hidden">{inspector}</div>}
    </>}
    <div className="flex shrink-0 items-center gap-2 border-t border-ink bg-paper-dim px-4 py-2 font-mono text-[9px] text-ink-muted"><FolderOpen size={11} /><span className="truncate">{demoMode ? 'Demo circuit · simulated' : rootPath ?? 'No local project'}</span><span className="ml-auto">Readings: {shownReadings.length || 'NULL'}</span></div>
  </div></AppShell>
}
