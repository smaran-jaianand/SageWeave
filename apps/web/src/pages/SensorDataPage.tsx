import { useState } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import {
  Activity, ChevronDown, Circle, Cpu, Gauge, Radio, Search,
  SlidersHorizontal, Wifi, X,
} from 'lucide-react'
import { useDemoMode } from '@/context/DemoModeContext'

const SOURCE_GUIDES = [
  ['Arduino', 'USB serial / Firmata', 'Attach an Arduino, map analog or digital pins, then register each sensor.'],
  ['ESP32', 'Wi-Fi / MQTT', 'Subscribe to a topic per sensor and define its unit and safe range.'],
  ['Raspberry Pi', 'GPIO / I²C / SPI', 'Read sensors locally or publish measurements through MQTT.'],
] as const

const DEMO_READINGS = [
  { sensor: 'BME680 Temperature', source: 'ESP32 / I²C', reading: '31.8 °C', status: 'Healthy', received: 'now' },
  { sensor: 'SPS30 PM2.5', source: 'ESP32 / UART', reading: '42 µg/m³', status: 'Warning', received: '1s ago' },
  { sensor: 'Soil moisture', source: 'Arduino / A2', reading: '38%', status: 'Healthy', received: '2s ago' },
  { sensor: 'CO₂ concentration', source: 'Raspberry Pi / I²C', reading: '612 ppm', status: 'Healthy', received: '2s ago' },
] as const

function Metric({ label, note, value = 'NULL' }: { label: string; note: string; value?: string }) {
  return (
    <div className="bg-paper-bright border-2 border-ink px-4 py-3.5">
      <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted">{label}</p>
      <div className="flex items-baseline gap-2 mt-1">
        <p className={`font-heading text-[25px] font-bold leading-none ${value === 'NULL' ? 'text-ink-muted' : 'text-ink'}`}>{value}</p>
        <p className="font-mono text-[9px] text-ink-muted truncate">{note}</p>
      </div>
    </div>
  )
}

function NullCell() {
  return <span className="font-mono text-[10px] text-ink-muted">NULL</span>
}

export function SensorDataPage() {
  const { enabled: demoMode } = useDemoMode()
  const [showSetup, setShowSetup] = useState(false)
  const [query, setQuery] = useState('')
  const [board, setBoard] = useState('')
  const [selectedSensor, setSelectedSensor] = useState<string>()
  const filtered = DEMO_READINGS.filter(reading =>
    reading.sensor.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!board || reading.source.startsWith(board + ' / ')),
  )
  const selected = demoMode ? filtered.find(reading => reading.sensor === selectedSensor) ?? filtered[0] : undefined
  const [selectedBoard, selectedBus] = selected?.source.split(' / ') ?? []


  return (
    <AppShell topbarTitle="Sensor Data">
      <div className="h-full overflow-y-auto bg-paper">
        <div className="max-w-[1480px] mx-auto px-6 py-6 space-y-5">
          <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink pb-5">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 bg-accent-yellow border-2 border-ink flex items-center justify-center"><Radio size={14} strokeWidth={2.5} /></span>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-ink-muted">Physical computing workspace</p>
              </div>
              <h1 className="font-heading text-[36px] font-bold text-ink mt-2 leading-none">Sensor Data</h1>
              <p className="font-body text-[13px] text-ink-muted mt-2">Preview simulated board readings in Demo Mode. Live sensor connectors are pending.</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-2 border border-ink/25 bg-paper-bright px-3 py-2">
                <span className={`w-2 h-2 rounded-full ${demoMode ? 'bg-[#16A34A]' : 'bg-ink-muted'}`} />
                <span className="font-mono text-[10px] text-ink-dim">{demoMode ? 'Demo sources connected' : 'No source connected'}</span>
              </div>
              <button onClick={() => setShowSetup(value => !value)} className="btn btn-primary text-[10px] py-2 px-3">
                <Cpu size={12} /> Source options
              </button>
            </div>
          </header>

          {showSetup && (
            <section className="border-2 border-ink bg-paper-bright shadow-hard-sm animate-fadein">
              <div className="px-4 py-3 border-b border-ink/20 flex items-center justify-between gap-3 bg-paper-dim">
                <div className="flex items-center gap-2"><Wifi size={14} className="text-accent-blue" /><p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink">Connect a sensor source</p></div>
                <button onClick={() => setShowSetup(false)} className="font-mono text-[10px] text-ink-muted hover:text-ink">Close</button>
              </div>
              <div className="grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-ink/15">
                {SOURCE_GUIDES.map(([title, transport, detail]) => (
                  <div key={title} className="p-4">
                    <p className="font-heading text-[16px] font-bold text-ink">{title}</p>
                    <p className="font-mono text-[10px] text-accent-blue mt-1">{transport}</p>
                    <p className="font-body text-[12px] text-ink-muted leading-relaxed mt-3">{detail}</p>
                    <span className="inline-flex mt-3 font-mono text-[9px] uppercase tracking-widest text-ink-muted border border-ink/25 px-2 py-1">Connector pending</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <Metric label="Sensors online" value={demoMode ? '4' : 'NULL'} note={demoMode ? 'simulated streams' : 'awaiting source'} />
            <Metric label="Need attention" value={demoMode ? '1' : 'NULL'} note={demoMode ? 'sample threshold alert' : 'awaiting readings'} />
            <Metric label="Connected boards" value={demoMode ? '3' : 'NULL'} note={demoMode ? 'demo adapters' : 'no board registered'} />
            <Metric label="Last sync" value={demoMode ? 'NOW' : 'NULL'} note={demoMode ? 'simulated telemetry' : 'no telemetry received'} />
          </section>

          <section className="grid xl:grid-cols-[minmax(0,1fr)_310px] gap-5">
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-heading text-[20px] font-bold text-ink">{demoMode ? 'Simulated readings' : 'Live readings'}</p>
                  <p className="font-mono text-[10px] text-ink-muted mt-0.5">{demoMode ? 'Showing clearly labelled simulated readings.' : 'Values remain NULL until a configured device publishes telemetry.'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-2 bg-paper-dim border-2 border-ink/30 px-2.5 py-1.5 opacity-70">
                    <Search size={12} className="text-ink-muted" />
                    <input disabled={!demoMode} value={query} onChange={event => setQuery(event.target.value)} placeholder="Find sensor" className="w-28 bg-transparent outline-none font-mono text-[10px] placeholder:text-ink-muted disabled:cursor-not-allowed" />
                  </label>
                  <div className="relative opacity-70">
                    <SlidersHorizontal size={11} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
                    <select aria-label="Filter by board" value={board} onChange={event => setBoard(event.target.value)} disabled={!demoMode} className="appearance-none bg-paper-dim border-2 border-ink/30 pl-7 pr-7 py-1.5 outline-none font-mono text-[10px] text-ink-muted disabled:cursor-not-allowed">
                      <option value="">All boards</option>
                      {SOURCE_GUIDES.map(([name]) => <option key={name}>{name}</option>)}
                    </select>
                    <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-ink-muted" />
                  </div>
                </div>
              </div>

              {demoMode ? <div className="grid min-h-[260px] gap-3 border-2 border-ink bg-paper-bright p-4 sm:grid-cols-2">
                {!filtered.length && <p className="p-4 text-sm text-ink-muted">No matching sensors.</p>}
                {filtered.map((reading, index) => <button type="button" key={reading.sensor} onClick={() => setSelectedSensor(reading.sensor)} aria-pressed={selected?.sensor === reading.sensor} className="border border-ink bg-paper-dim p-4 text-left aria-pressed:border-accent-blue"><div className="flex items-center justify-between"><Radio size={15} className="text-accent-blue" /><span className="font-mono text-[8px] font-bold uppercase text-accent-yellow-dim">Simulated</span></div><p className="mt-4 font-heading text-[15px] font-bold">{reading.sensor}</p><p className="mt-1 font-mono text-[20px] font-bold">{reading.reading}</p><div className="mt-3 h-10 overflow-hidden border-b border-ink/20"><svg viewBox="0 0 180 40" className="h-full w-full" preserveAspectRatio="none"><polyline points={Array.from({ length: 10 }, (_, point) => `${point * 20},${28 - Math.sin((point + index) * .8) * 10}`).join(' ')} fill="none" stroke={reading.status === 'Warning' ? '#c47d00' : '#0055ff'} strokeWidth="2" /></svg></div><p className="mt-2 font-mono text-[8px] text-ink-muted">{reading.source}</p></button>)}
              </div> : <div className="border-2 border-dashed border-ink/30 bg-paper-bright min-h-[260px] flex flex-col items-center justify-center px-6 text-center">
                <span className="w-12 h-12 border-2 border-ink/25 bg-paper-dim flex items-center justify-center text-ink-muted"><Radio size={22} /></span>
                <p className="font-heading text-[21px] font-bold text-ink mt-4">NULL</p>
                <p className="font-body text-[13px] text-ink-muted max-w-sm mt-2 leading-relaxed">No sensor readings are stored for this project. Set up a device source to register sensors and begin ingesting data.</p>
                <button onClick={() => setShowSetup(true)} className="btn btn-outline text-[10px] py-2 px-3 mt-5"><Cpu size={12} /> View connection options</button>
              </div>}

              <div className="border-2 border-ink bg-paper-bright">
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-ink/20 bg-paper-dim">
                  <div className="flex items-center gap-2"><Activity size={14} className="text-accent-blue" /><p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink">Recent telemetry</p></div>
                  <span className="font-mono text-[9px] text-ink-muted">{demoMode ? `${filtered.length} simulated events` : 'NULL'}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] font-mono text-[10px]">
                    <thead className="text-ink-muted uppercase tracking-widest text-[8px] border-b border-ink/10">
                      <tr><th className="text-left px-4 py-2.5 font-semibold">Sensor</th><th className="text-left px-3 py-2.5 font-semibold">Board / interface</th><th className="text-right px-3 py-2.5 font-semibold">Reading</th><th className="text-left px-3 py-2.5 font-semibold">Status</th><th className="text-right px-4 py-2.5 font-semibold">Received</th></tr>
                    </thead>
                    <tbody>{demoMode ? filtered.map((reading) => <tr key={reading.sensor} className="border-b border-ink/10"><td className="px-4 py-3 font-semibold">{reading.sensor}</td><td className="px-3 py-3 text-ink-muted">{reading.source}</td><td className="px-3 py-3 text-right font-bold">{reading.reading}</td><td className="px-3 py-3"><span className={reading.status === 'Warning' ? 'text-[#92400E]' : 'text-[#166534]'}>{reading.status}</span></td><td className="px-4 py-3 text-right text-ink-muted">{reading.received}</td></tr>) : <tr className="border-b border-ink/10"><td className="px-4 py-4"><NullCell /></td><td className="px-3 py-4"><NullCell /></td><td className="px-3 py-4 text-right"><NullCell /></td><td className="px-3 py-4"><NullCell /></td><td className="px-4 py-4 text-right"><NullCell /></td></tr>}</tbody>
                  </table>
                </div>
              </div>
            </div>

            <aside className="border-2 border-ink bg-paper-bright h-fit xl:sticky xl:top-4">
              <div className="px-4 py-3 bg-ink text-paper-bright border-b-2 border-ink flex items-center gap-2"><Gauge size={14} className="text-accent-yellow" /><p className="font-mono text-[10px] uppercase font-bold tracking-widest">Sensor inspector</p></div>
              <div className="p-4">
                <div className="flex items-start gap-3"><span className="w-9 h-9 border-2 border-ink/20 bg-paper-dim text-ink-muted flex items-center justify-center"><Search size={17} /></span><div><p className="font-heading text-[17px] font-bold text-ink leading-tight">{selected?.sensor ?? 'NULL'}</p><p className="font-mono text-[10px] text-ink-muted mt-1">{selected ? 'Simulated sensor selected.' : 'No sensor selected.'}</p></div></div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  {(selected ? [['Current', selected.reading], ['Health', selected.status], ['Board', selectedBoard], ['Pin / bus', selectedBus]] : [['Current', 'NULL'], ['Health', 'NULL'], ['Board', 'NULL'], ['Pin / bus', 'NULL']]).map(([label, value]) => <div key={label}><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">{label}</p><p className="font-mono text-[12px] text-ink-muted mt-2">{value}</p></div>)}
                </div>
                <div className="mt-5 pt-4 border-t border-ink/15"><div className="flex justify-between font-mono text-[9px] text-ink-muted"><span>Safe range</span><span>NULL</span></div><div className="h-2 bg-paper-muted mt-2" /></div>
                <div className="mt-5 pt-4 border-t border-ink/15"><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted mb-2">Recent trend</p><div className="h-9 border-b border-dashed border-ink/30 flex items-end pb-1"><span className="font-mono text-[9px] text-ink-muted">NULL</span></div></div>
              </div>
              <div className="border-t border-ink/15 bg-paper-dim px-4 py-3 flex items-start gap-2"><Circle size={8} className={demoMode ? 'text-accent-yellow mt-1 flex-shrink-0' : 'text-ink-muted mt-1 flex-shrink-0'} fill="currentColor" /><p className="font-mono text-[9px] text-ink-muted leading-relaxed">{demoMode ? 'Demo Mode is active. Every value in this inspector is simulated.' : 'No sensor source is connected. Values will remain NULL until telemetry is received.'}</p></div>
            </aside>
          </section>

          <section className="grid md:grid-cols-3 gap-3 pb-4">
            {SOURCE_GUIDES.map(([board, transport]) => <div key={board} className="border border-ink/25 bg-paper-bright px-4 py-3 flex items-center gap-3"><span className="w-8 h-8 border border-ink/25 bg-paper-dim text-ink-muted flex items-center justify-center"><Cpu size={15} /></span><div className="min-w-0 flex-1"><p className="font-mono text-[11px] font-semibold text-ink">{board}</p><p className="font-mono text-[9px] text-ink-muted mt-0.5">{transport}</p></div><span className={`font-mono text-[9px] flex items-center gap-1 ${demoMode ? 'text-[#166534]' : 'text-ink-muted'}`}>{demoMode ? <Radio size={10} /> : <X size={10} />} {demoMode ? 'DEMO' : 'NULL'}</span></div>)}
          </section>
        </div>
      </div>
    </AppShell>
  )
}
