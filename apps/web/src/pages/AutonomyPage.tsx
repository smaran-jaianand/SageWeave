import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Battery,
  BookOpen,
  Box,
  Cable,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Code2,
  Compass,
  Cpu,
  Droplets,
  Eye,
  Gauge,
  Globe2,
  HardDrive,
  Info,
  LayoutDashboard,
  ListFilter,
  Map as MapIcon,
  Navigation,
  Pause,
  Plane,
  Play,
  Radio,
  RotateCcw,
  Route,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Ship,
  Signal,
  SlidersHorizontal,
  Thermometer,
  Truck,
  Waves,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { AppShell } from '@/components/layout/AppShell'
import { ResizableBottomPanel, ResizableSidebar } from '@/components/ui/ResizablePanel'
import { useProjectScopedState } from '@/hooks/useProjectScopedState'
import { useResize } from '@/hooks/useResize'
import { useDemoMode } from '@/context/DemoModeContext'
import { InteractiveFleetGlobe, type GlobeFleetAsset } from '@/components/autonomy/InteractiveFleetGlobe'

type PlatformType = 'uav' | 'rover' | 'surface' | 'underwater' | 'fixed'
type Severity = 'healthy' | 'warning' | 'critical' | 'offline'

interface SensorReading {
  name: string
  value: string
  source: string
  confidence: number
  state: Severity
}

interface AutonomyAlert {
  id: string
  severity: Exclude<Severity, 'offline'>
  title: string
  why: string
  action: string
  humanReview?: boolean
}

interface MissionEvent {
  time: string
  title: string
  detail: string
  kind: 'mission' | 'sensor' | 'mode' | 'alert'
}

interface AutonomySystem {
  id: string
  name: string
  callsign: string
  type: PlatformType
  online: boolean
  health: number
  activeAlerts: number
  position: { latitude: number; longitude: number; altitude?: number; depth?: number }
  orientation: { heading: number; pitch: number; roll: number }
  velocity: { speed: number; vertical: number; unit: string }
  mission: {
    name: string
    state: string
    progress: number
    currentTask: string
    completed: number
    total: number
    nextAction: string
    eta: string
  }
  autonomyMode: string
  navigation: { confidence: number; accuracy: string; drift: string; latency: string }
  communication: { protocol: string; rate: string; signal: number; latency: number; packetLoss: number; lastSeen: string }
  power: { level: number; source: string; draw: string; remaining: string }
  vehicleHealth: { propulsion: string; compute: number; storage: number; temperature: string; maintenance: string }
  environment: Record<string, string>
  platformMetrics: Array<{ label: string; value: string; state?: Severity }>
  sensors: SensorReading[]
  alerts: AutonomyAlert[]
  events: MissionEvent[]
  explanation: string
}

const DEMO_SYSTEMS: AutonomySystem[] = [
  {
    id: 'aquila-07', name: 'Aquila 07', callsign: 'UAV-A07', type: 'uav', online: true, health: 82, activeAlerts: 1,
    position: { latitude: 17.4447, longitude: 78.3498, altitude: 86 },
    orientation: { heading: 128, pitch: 1.8, roll: -0.7 }, velocity: { speed: 0.2, vertical: 0, unit: 'm/s' },
    mission: { name: 'Corridor thermal survey', state: 'Holding', progress: 64, currentTask: 'Hold at checkpoint C-04', completed: 7, total: 11, nextAction: 'Resume survey leg after GPS recovery', eta: '12 min' },
    autonomyMode: 'Position Hold', navigation: { confidence: 71, accuracy: '± 1.8 m', drift: '0.7 m/min', latency: '82 ms' },
    communication: { protocol: 'MAVLink 2', rate: '9.8 Hz', signal: 76, latency: 118, packetLoss: 1.8, lastSeen: 'now' },
    power: { level: 68, source: '6S LiPo', draw: '18.4 A', remaining: '21 min' },
    vehicleHealth: { propulsion: 'Nominal', compute: 46, storage: 38, temperature: '54 °C', maintenance: 'Propeller inspection in 6 h' },
    environment: { Wind: '8.4 m/s NE', Visibility: '7.2 km', Temperature: '31 °C' },
    platformMetrics: [
      { label: 'Altitude', value: '86 m' }, { label: 'Flight mode', value: 'POS HOLD', state: 'warning' },
      { label: 'GPS / RTK', value: 'Float · 14 sats', state: 'warning' }, { label: 'Wind', value: '8.4 m/s NE' },
      { label: 'Battery', value: '68% · 21 min' }, { label: 'Payload', value: 'Thermal + RGB' },
    ],
    sensors: [
      { name: 'GPS / RTK', value: 'RTK float · 14 sats', source: 'u-blox F9P', confidence: 68, state: 'warning' },
      { name: 'IMU', value: '200 Hz · calibrated', source: 'Pixhawk IMU 1', confidence: 97, state: 'healthy' },
      { name: 'Compass', value: '128° · variance 3°', source: 'IST8310', confidence: 88, state: 'healthy' },
      { name: 'Thermal', value: '640 × 512 · 30 Hz', source: 'Boson payload', confidence: 96, state: 'healthy' },
      { name: 'Visual SLAM', value: '42 features tracked', source: 'Front RGB', confidence: 74, state: 'warning' },
    ],
    alerts: [{ id: 'a-gps', severity: 'warning', title: 'Navigation confidence degraded', why: 'RTK changed from fixed to float and horizontal accuracy widened from 0.18 m to 1.8 m.', action: 'Continue holding position and review GPS visibility before mission resume.' }],
    events: [
      { time: '10:42:18', title: 'Position hold entered', detail: 'Navigation confidence crossed the configured 75% threshold.', kind: 'mode' },
      { time: '10:42:12', title: 'RTK fix degraded', detail: 'Receiver changed from fixed to float; accuracy is now ±1.8 m.', kind: 'sensor' },
      { time: '10:39:44', title: 'Checkpoint C-04 reached', detail: 'Thermal scan segment 7 of 11 completed.', kind: 'mission' },
      { time: '10:37:09', title: 'Wind advisory', detail: 'Crosswind increased above 8 m/s for 14 seconds.', kind: 'alert' },
    ],
    explanation: 'Aquila 07 is holding position because GPS confidence dropped below the configured 75% threshold. IMU and compass remain healthy, so the vehicle is stable while the navigation fix recovers.',
  },
  {
    id: 'terra-03', name: 'Terra 03', callsign: 'UGV-T03', type: 'rover', online: true, health: 94, activeAlerts: 0,
    position: { latitude: 17.4464, longitude: 78.3522 },
    orientation: { heading: 44, pitch: 2.1, roll: 0.8 }, velocity: { speed: 1.4, vertical: 0, unit: 'm/s' },
    mission: { name: 'Warehouse aisle audit', state: 'Executing', progress: 78, currentTask: 'Scan aisle B-12', completed: 14, total: 18, nextAction: 'Turn toward checkpoint B-13', eta: '7 min' },
    autonomyMode: 'Path Follow', navigation: { confidence: 96, accuracy: '± 0.06 m', drift: '0.02 m/min', latency: '34 ms' },
    communication: { protocol: 'ROS 2 / DDS', rate: '20 Hz', signal: 91, latency: 34, packetLoss: 0.2, lastSeen: 'now' },
    power: { level: 77, source: '48 V Li-ion', draw: '7.2 A', remaining: '2 h 18 min' },
    vehicleHealth: { propulsion: '4 motors nominal', compute: 58, storage: 42, temperature: '47 °C', maintenance: 'Wheel alignment in 22 h' },
    environment: { Terrain: 'Smooth concrete', Gradient: '2.1°', Temperature: '26 °C' },
    platformMetrics: [
      { label: 'Wheel odometry', value: '1.42 m/s' }, { label: 'Terrain', value: 'Concrete · dry' },
      { label: 'Obstacle', value: '3.8 m clear' }, { label: 'Motor health', value: '4 / 4 nominal' },
      { label: 'Path progress', value: '78%' }, { label: 'Slip estimate', value: '1.2%' },
    ],
    sensors: [
      { name: 'LiDAR', value: '360° · 10 Hz', source: 'Ouster OS0', confidence: 98, state: 'healthy' },
      { name: 'Wheel odometry', value: '1.42 m/s', source: '4 encoders', confidence: 96, state: 'healthy' },
      { name: 'Depth camera', value: '4.1 m clear', source: 'RealSense D455', confidence: 93, state: 'healthy' },
      { name: 'IMU', value: '100 Hz · calibrated', source: 'BNO085', confidence: 97, state: 'healthy' },
    ],
    alerts: [],
    events: [
      { time: '10:43:01', title: 'Aisle B-12 entered', detail: 'Marker alignment confirmed within 4 cm.', kind: 'mission' },
      { time: '10:41:36', title: 'Speed profile adjusted', detail: 'Reduced to 1.4 m/s near pedestrian zone.', kind: 'mode' },
      { time: '10:38:14', title: 'Checkpoint B-11 complete', detail: 'Inventory scan uploaded successfully.', kind: 'mission' },
    ],
    explanation: 'Terra 03 is following its planned aisle route. LiDAR, wheel odometry, and the depth camera agree on position, so navigation confidence is high and no intervention is recommended.',
  },
  {
    id: 'nereid-sv2', name: 'Nereid SV2', callsign: 'USV-N02', type: 'surface', online: true, health: 73, activeAlerts: 2,
    position: { latitude: 17.4413, longitude: 78.3557 },
    orientation: { heading: 286, pitch: 1.1, roll: 4.2 }, velocity: { speed: 2.8, vertical: 0, unit: 'kn' },
    mission: { name: 'Reservoir water survey', state: 'Rerouting', progress: 41, currentTask: 'Avoid exclusion buoy', completed: 5, total: 12, nextAction: 'Join route at checkpoint W-06', eta: '26 min' },
    autonomyMode: 'Collision Avoidance', navigation: { confidence: 84, accuracy: '± 0.7 m', drift: '0.1 m/min', latency: '146 ms' },
    communication: { protocol: 'MQTT / LTE', rate: '5 Hz', signal: 64, latency: 146, packetLoss: 3.2, lastSeen: 'now' },
    power: { level: 55, source: 'Battery + solar', draw: '11.8 A', remaining: '3 h 42 min' },
    vehicleHealth: { propulsion: 'Port motor warm', compute: 63, storage: 61, temperature: '61 °C', maintenance: 'Inspect port shaft after mission' },
    environment: { Current: '0.7 kn SE', Waves: '0.4 m', Water: '29 °C · pH 7.4' },
    platformMetrics: [
      { label: 'Heading', value: '286° WNW' }, { label: 'Current', value: '0.7 kn SE' },
      { label: 'Waves', value: '0.4 m' }, { label: 'Route', value: 'Reroute +36 m', state: 'warning' },
      { label: 'Water temp', value: '29 °C' }, { label: 'Propulsion', value: 'Port warm', state: 'warning' },
    ],
    sensors: [
      { name: 'Marine radar', value: '2 contacts', source: 'FMCW radar', confidence: 92, state: 'healthy' },
      { name: 'GPS', value: '3D fix · ±0.7 m', source: 'GNSS receiver', confidence: 91, state: 'healthy' },
      { name: 'Water probe', value: 'pH 7.4 · 29 °C', source: 'Multi-parameter', confidence: 89, state: 'healthy' },
      { name: 'Motor current', value: 'Port +18%', source: 'ESC telemetry', confidence: 95, state: 'warning' },
    ],
    alerts: [
      { id: 'n-motor', severity: 'warning', title: 'Port propulsion temperature rising', why: 'Port motor temperature reached 61 °C and has increased 8 °C in ten minutes.', action: 'Review after the survey leg; reduce mission speed in simulation if temperature exceeds 68 °C.' },
      { id: 'n-route', severity: 'warning', title: 'Route deviation active', why: 'A detected buoy overlaps the original corridor by 4.6 m.', action: 'Review the previewed 36 m avoidance path before accepting it in the vehicle control system.' },
    ],
    events: [
      { time: '10:42:40', title: 'Avoidance route generated', detail: 'Preview diverts 36 m east of the exclusion buoy.', kind: 'mode' },
      { time: '10:42:25', title: 'New radar contact', detail: 'Stationary buoy classified with 92% confidence.', kind: 'sensor' },
      { time: '10:40:03', title: 'Motor temperature advisory', detail: 'Port drive crossed the 60 °C warning threshold.', kind: 'alert' },
    ],
    explanation: 'Nereid SV2 is previewing a route around a newly detected buoy. The detour has not been sent to the vessel. A human review is required because the route changes the planned survey corridor.',
  },
  {
    id: 'abyss-01', name: 'Abyss 01', callsign: 'AUV-B01', type: 'underwater', online: false, health: 41, activeAlerts: 2,
    position: { latitude: 17.4388, longitude: 78.3474, depth: 34 },
    orientation: { heading: 192, pitch: -3.4, roll: 0.4 }, velocity: { speed: 0, vertical: 0, unit: 'm/s' },
    mission: { name: 'Intake structure scan', state: 'Link lost', progress: 32, currentTask: 'Failsafe surfaced / awaiting link', completed: 3, total: 9, nextAction: 'Confirm location through recovery beacon', eta: 'Unknown' },
    autonomyMode: 'Failsafe', navigation: { confidence: 52, accuracy: '± 4.6 m', drift: '1.4 m/min', latency: '—' },
    communication: { protocol: 'Acoustic / tether', rate: '0 Hz', signal: 0, latency: 0, packetLoss: 100, lastSeen: '2m 14s ago' },
    power: { level: 43, source: 'Pressure Li-ion', draw: '—', remaining: '1 h 09 min est.' },
    vehicleHealth: { propulsion: 'Last known nominal', compute: 0, storage: 71, temperature: '18 °C last known', maintenance: 'Recovery inspection required' },
    environment: { Depth: '34 m last known', Pressure: '4.4 bar', Water: '18 °C · turbidity high' },
    platformMetrics: [
      { label: 'Depth', value: '34 m last known', state: 'offline' }, { label: 'Pressure', value: '4.4 bar' },
      { label: 'Sonar', value: 'No current feed', state: 'critical' }, { label: 'Link quality', value: 'Offline', state: 'critical' },
      { label: 'Water quality', value: 'Turbidity high', state: 'warning' }, { label: 'Recovery beacon', value: 'Listening', state: 'warning' },
    ],
    sensors: [
      { name: 'Imaging sonar', value: 'No current frames', source: 'BlueView P900', confidence: 0, state: 'offline' },
      { name: 'Pressure', value: '4.4 bar last known', source: 'Depth transducer', confidence: 62, state: 'offline' },
      { name: 'Water quality', value: 'High turbidity', source: 'Optical probe', confidence: 81, state: 'warning' },
      { name: 'Acoustic modem', value: 'No response', source: 'EvoLogics link', confidence: 100, state: 'critical' },
    ],
    alerts: [
      { id: 'b-link', severity: 'critical', title: 'Vehicle communication lost', why: 'No acoustic or tether telemetry has been received for 2 minutes 14 seconds.', action: 'Initiate the documented recovery procedure and verify the surface beacon.', humanReview: true },
      { id: 'b-nav', severity: 'warning', title: 'Last navigation estimate degraded', why: 'Dead-reckoning drift reached 1.4 m/min before the link was lost.', action: 'Treat the last position as an uncertainty area, not an exact recovery point.', humanReview: true },
    ],
    events: [
      { time: '10:40:47', title: 'Communication lost', detail: 'Acoustic packets and tether heartbeat stopped.', kind: 'alert' },
      { time: '10:40:42', title: 'Failsafe requested', detail: 'Last received state indicated controlled ascent.', kind: 'mode' },
      { time: '10:39:51', title: 'Navigation drift warning', detail: 'DVL bottom lock became intermittent.', kind: 'sensor' },
    ],
    explanation: 'Abyss 01 is offline. Its last message reported a failsafe ascent after navigation drift increased. The displayed position is only an estimate; recovery decisions require human review and an independent beacon fix.',
  },
  {
    id: 'fieldnet-west', name: 'FieldNet West', callsign: 'IOT-FW8', type: 'fixed', online: true, health: 89, activeAlerts: 1,
    position: { latitude: 17.4481, longitude: 78.3459 },
    orientation: { heading: 0, pitch: 0, roll: 0 }, velocity: { speed: 0, vertical: 0, unit: 'm/s' },
    mission: { name: 'Air-quality monitoring', state: 'Monitoring', progress: 100, currentTask: 'Stream station values', completed: 8, total: 8, nextAction: 'Run hourly anomaly model', eta: '17 min' },
    autonomyMode: 'Threshold Monitor', navigation: { confidence: 100, accuracy: 'Fixed node', drift: '0', latency: '210 ms' },
    communication: { protocol: 'MQTT / LoRaWAN', rate: '0.2 Hz', signal: 72, latency: 210, packetLoss: 0.7, lastSeen: 'now' },
    power: { level: 91, source: 'Solar + LiFePO4', draw: '1.8 W', remaining: '6.4 days reserve' },
    vehicleHealth: { propulsion: 'Not applicable', compute: 22, storage: 49, temperature: '42 °C', maintenance: 'Calibrate gas sensor in 12 days' },
    environment: { Temperature: '33.2 °C', Humidity: '61%', Air: 'AQI 118' },
    platformMetrics: [
      { label: 'PM2.5', value: '42 µg/m³', state: 'warning' }, { label: 'CO₂', value: '612 ppm' },
      { label: 'Temperature', value: '33.2 °C' }, { label: 'Connectivity', value: '8 / 8 nodes' },
      { label: 'Protocol', value: 'MQTT healthy' }, { label: 'Anomalies', value: '1 active', state: 'warning' },
    ],
    sensors: [
      { name: 'PM2.5', value: '42 µg/m³', source: 'SPS30 / node 4', confidence: 94, state: 'warning' },
      { name: 'CO₂', value: '612 ppm', source: 'SCD41 / node 4', confidence: 96, state: 'healthy' },
      { name: 'Temperature', value: '33.2 °C', source: 'BME680 / node 4', confidence: 98, state: 'healthy' },
      { name: 'Gas index', value: '147', source: 'BME680 / node 4', confidence: 87, state: 'healthy' },
    ],
    alerts: [{ id: 'f-pm', severity: 'warning', title: 'Particulate threshold exceeded', why: 'PM2.5 at node 4 remained above 35 µg/m³ for 18 minutes.', action: 'Review the nearby construction event and compare against nodes 3 and 5.' }],
    events: [
      { time: '10:42:56', title: 'PM2.5 anomaly confirmed', detail: 'Node 4 exceeded its rolling baseline by 2.3σ.', kind: 'sensor' },
      { time: '10:42:10', title: 'Cross-node comparison', detail: 'Nodes 3 and 5 remain within normal range.', kind: 'mission' },
      { time: '10:30:00', title: 'Hourly health check', detail: 'All eight nodes responded; no protocol faults found.', kind: 'mission' },
    ],
    explanation: 'FieldNet West is healthy overall, but node 4 reports elevated particulate matter. Nearby nodes do not show the same rise, so SageWeave marks it as a local anomaly for review rather than a network-wide event.',
  },
]

const PLATFORM_LABELS: Record<PlatformType, string> = {
  uav: 'UAV', rover: 'Rover / AGV', surface: 'Surface vessel', underwater: 'Underwater', fixed: 'Fixed sensor / IoT',
}

const PLATFORM_ICONS = { uav: Plane, rover: Truck, surface: Ship, underwater: Waves, fixed: Radio } satisfies Record<PlatformType, typeof Plane>

const STATUS_STYLES: Record<Severity, string> = {
  healthy: 'border-[#2b7a45] bg-[#dfeee2] text-[#215f37]',
  warning: 'border-[#a66b00] bg-[#fff0bd] text-[#7b5000]',
  critical: 'border-accent-red bg-[#ffd9d5] text-accent-red',
  offline: 'border-ink-muted bg-paper-muted text-ink-muted',
}

function healthTone(system: AutonomySystem): Severity {
  if (!system.online) return 'offline'
  if (system.alerts.some((alert) => alert.severity === 'critical')) return 'critical'
  if (system.activeAlerts > 0 || system.health < 80) return 'warning'
  return 'healthy'
}

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(' ')
}

function StatusBadge({ tone, children }: { tone: Severity; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 border px-2 py-1 font-mono text-[8px] font-bold uppercase tracking-wider', STATUS_STYLES[tone])}>{children}</span>
}

function MetricBar({ value, tone = 'healthy' }: { value: number; tone?: Severity }) {
  const colour = tone === 'critical' ? 'bg-accent-red' : tone === 'warning' ? 'bg-[#c47d00]' : tone === 'offline' ? 'bg-ink-muted' : 'bg-[#2b7a45]'
  return <div className="h-1.5 overflow-hidden bg-paper-muted"><div className={cx('h-full transition-all', colour)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
}

type PanelId = 'fleet' | 'map' | 'explanation' | 'mission' | 'navigation' | 'sensors' | 'health' | 'communication' | 'risk' | 'telemetry' | 'timeline' | 'protocol' | 'simulation'
type DockZone = 'left' | 'center' | 'right' | 'top' | 'bottom'
type PanelPlacement = DockZone | 'closed'

const PANEL_META: Array<{ id: PanelId; title: string; shortTitle: string; icon: typeof MapIcon; defaultZone: DockZone }> = [
  { id: 'fleet', title: 'Fleet / System List', shortTitle: 'Fleet', icon: Navigation, defaultZone: 'left' },
  { id: 'map', title: 'Interactive Fleet Globe', shortTitle: 'Globe', icon: Globe2, defaultZone: 'center' },
  { id: 'explanation', title: 'Autonomy Explanation', shortTitle: 'Explain', icon: Info, defaultZone: 'right' },
  { id: 'mission', title: 'Mission Progress', shortTitle: 'Mission', icon: Route, defaultZone: 'center' },
  { id: 'navigation', title: 'Navigation Confidence', shortTitle: 'Navigation', icon: Compass, defaultZone: 'center' },
  { id: 'sensors', title: 'Sensor Feed', shortTitle: 'Sensors', icon: Radio, defaultZone: 'center' },
  { id: 'health', title: 'Vehicle / System Health', shortTitle: 'Health', icon: Activity, defaultZone: 'center' },
  { id: 'communication', title: 'Communication Health', shortTitle: 'Comms', icon: Signal, defaultZone: 'center' },
  { id: 'risk', title: 'Risk & Alert Centre', shortTitle: 'Alerts', icon: ShieldAlert, defaultZone: 'right' },
  { id: 'telemetry', title: 'Telemetry Charts', shortTitle: 'Telemetry', icon: Gauge, defaultZone: 'bottom' },
  { id: 'timeline', title: 'Decision Timeline', shortTitle: 'Timeline', icon: Clock3, defaultZone: 'bottom' },
  { id: 'protocol', title: 'Protocol & Data Flow', shortTitle: 'Data Flow', icon: Cable, defaultZone: 'center' },
  { id: 'simulation', title: 'Digital Twin / Simulation', shortTitle: 'Simulation', icon: Box, defaultZone: 'center' },
]

const PANEL_IDS = PANEL_META.map((panel) => panel.id)

const DEFAULT_PLACEMENTS: Record<PanelId, PanelPlacement> = {
  fleet: 'left', map: 'center', explanation: 'right', mission: 'center', navigation: 'center', sensors: 'center',
  health: 'center', communication: 'center', risk: 'right', telemetry: 'bottom', timeline: 'bottom', protocol: 'center', simulation: 'center',
}

interface AutonomyWorkspaceState {
  placements: Record<PanelId, PanelPlacement>
  active: Record<DockZone, PanelId | null>
  collapsed: Record<DockZone, boolean>
}

const DEFAULT_WORKSPACE: AutonomyWorkspaceState = {
  placements: DEFAULT_PLACEMENTS,
  active: { left: 'fleet', center: 'map', right: 'explanation', top: null, bottom: 'telemetry' },
  collapsed: { left: false, center: false, right: false, top: false, bottom: false },
}

function getPanelMeta(id: PanelId) {
  return PANEL_META.find((panel) => panel.id === id)!
}

function ResizableTopPanel({ children }: { children: ReactNode }) {
  const [height, handleRef] = useResize(255, 150, 460, 'down')
  return <div className="flex shrink-0 flex-col border-b-2 border-ink bg-paper-bright" style={{ height }}>
    <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    <div ref={handleRef} title="Drag to resize" className="h-1 shrink-0 cursor-row-resize hover:bg-accent-yellow/50" />
  </div>
}

function CollapsedDock({ zone, count, expand }: { zone: DockZone; count: number; expand: () => void }) {
  if (zone === 'left' || zone === 'right') {
    return <button onClick={expand} className={cx('flex w-9 shrink-0 items-center justify-center border-ink bg-paper-dim hover:bg-accent-yellow', zone === 'left' ? 'border-r-2' : 'border-l-2')} title={`Expand ${zone} dock`}>
      <span className="-rotate-90 whitespace-nowrap font-mono text-[8px] font-bold uppercase tracking-widest">{zone} · {count}</span>
    </button>
  }
  return <button onClick={expand} className="flex h-8 w-full shrink-0 items-center justify-between border-y border-ink bg-paper-dim px-3 hover:bg-accent-yellow" title={`Expand ${zone} dock`}>
    <span className="font-mono text-[8px] font-bold uppercase tracking-widest">{zone} dock · {count} panels</span><ChevronRight size={12} />
  </button>
}

function DockTabs({
  zone, panels, active, collapsed, onActivate, onClose, onCollapse, render,
}: {
  zone: DockZone
  panels: PanelId[]
  active: PanelId | null
  collapsed: boolean
  onActivate: (panel: PanelId) => void
  onClose: (panel: PanelId) => void
  onCollapse: () => void
  render: (panel: PanelId) => ReactNode
}) {
  const shown = active && panels.includes(active) ? active : panels[0]
  if (collapsed) return null
  return <section className="flex h-full min-h-0 min-w-0 flex-col bg-paper-bright">
    <header className="flex h-9 shrink-0 items-stretch border-b border-ink bg-paper-dim">
      <div className="flex min-w-0 flex-1 overflow-x-auto">
        {panels.map((panel) => {
          const meta = getPanelMeta(panel)
          const Icon = meta.icon
          return <div key={panel} className={cx('flex shrink-0 items-center border-r border-ink', shown === panel ? 'bg-paper-bright' : 'text-ink-muted')}>
            <button onClick={() => onActivate(panel)} title={meta.title} className="flex h-full items-center gap-1.5 px-2 font-mono text-[8px] font-bold uppercase tracking-wide">
              <Icon size={11} />{meta.shortTitle}
            </button>
            <button onClick={() => onClose(panel)} title={`Close ${meta.title}`} aria-label={`Close ${meta.title}`} className="mr-1 p-1 hover:bg-ink/10"><X size={10} /></button>
          </div>
        })}
      </div>
      <button onClick={onCollapse} title={`Collapse ${zone} dock`} aria-label={`Collapse ${zone} dock`} className="w-8 shrink-0 border-l border-ink hover:bg-accent-yellow"><ChevronDown size={13} className="mx-auto" /></button>
    </header>
    <div className="min-h-0 min-w-0 flex-1 overflow-auto">{shown ? render(shown) : null}</div>
  </section>
}

function FleetPanel({ systems, selectedId, onSelect }: { systems: AutonomySystem[]; selectedId: string; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PlatformType | 'all'>('all')
  const visible = systems.filter((system) => (filter === 'all' || system.type === filter) && `${system.name} ${system.callsign}`.toLowerCase().includes(query.toLowerCase()))

  return <div className="flex h-full min-h-[320px] flex-col">
    <div className="border-b border-ink/20 p-3">
      <div className="relative"><Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search fleet…" className="search-input py-2 pl-8 text-[10px]" /></div>
      <div className="mt-2 flex gap-1 overflow-x-auto pb-1">
        {(['all', 'uav', 'rover', 'surface', 'underwater', 'fixed'] as const).map((type) => <button key={type} onClick={() => setFilter(type)} className={cx('shrink-0 border border-ink px-2 py-1 font-mono text-[7px] font-bold uppercase', filter === type ? 'bg-ink text-paper-bright' : 'bg-paper-bright hover:bg-paper-dim')}>{type === 'all' ? 'All' : PLATFORM_LABELS[type]}</button>)}
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {visible.map((system) => {
        const Icon = PLATFORM_ICONS[system.type]
        const tone = healthTone(system)
        return <button key={system.id} onClick={() => onSelect(system.id)} className={cx('w-full border-b border-ink/20 p-3 text-left transition-colors', selectedId === system.id ? 'bg-accent-yellow/25' : 'hover:bg-paper-dim')}>
          <div className="flex items-start gap-2.5">
            <span className={cx('grid h-8 w-8 shrink-0 place-items-center border', STATUS_STYLES[tone])}><Icon size={15} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2"><div><p className="truncate font-heading text-xs font-bold">{system.name}</p><p className="font-mono text-[8px] text-ink-muted">{system.callsign} · {PLATFORM_LABELS[system.type]}</p></div><span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', system.online ? 'bg-[#2b7a45]' : 'bg-ink-muted')} /></div>
              <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-2"><MetricBar value={system.health} tone={tone} /><span className="font-mono text-[8px] font-bold">{system.health}%</span></div>
              <div className="mt-2 flex items-center justify-between font-mono text-[8px]"><span>{system.mission.state}</span><span className={system.activeAlerts ? 'text-accent-red' : 'text-[#2b7a45]'}>{system.activeAlerts ? `${system.activeAlerts} alert${system.activeAlerts > 1 ? 's' : ''}` : 'Clear'}</span></div>
            </div>
          </div>
        </button>
      })}
      {!visible.length && <div className="p-6 text-center"><ListFilter size={22} className="mx-auto text-ink-muted" /><p className="mt-2 font-mono text-[9px] text-ink-muted">No systems match this filter.</p></div>}
    </div>
    <div className="border-t border-ink/20 bg-paper-dim p-3 font-mono text-[8px] text-ink-muted"><span className="text-[#2b7a45]">{systems.filter((system) => system.online).length} online</span> · {systems.filter((system) => !system.online).length} offline · {systems.reduce((sum, system) => sum + system.activeAlerts, 0)} alerts</div>
  </div>
}

function FleetGlobe({ systems, selected, tick, onSelect }: { systems: AutonomySystem[]; selected: AutonomySystem; tick: number; onSelect: (id: string) => void }) {
  const assets: GlobeFleetAsset[] = systems.map((system) => ({
    id: system.id,
    name: system.name,
    callsign: system.callsign,
    latitude: system.position.latitude,
    longitude: system.position.longitude,
    heading: system.orientation.heading,
    state: system.online ? system.mission.state : 'Offline',
    tone: healthTone(system),
  }))
  return <InteractiveFleetGlobe assets={assets} selectedId={selected.id} tick={tick} onSelect={onSelect} />
}

function ExplanationPanel({ system, scenario }: { system: AutonomySystem; scenario: SimulationScenario }) {
  const explanation = scenario === 'gps' ? 'Simulation: GPS accuracy is widening while IMU data remains stable. The safe recommendation is to pause route progression and wait for another trusted navigation source.' : scenario === 'link' ? 'Simulation: telemetry packets stopped arriving. The dashboard marks all values as stale and requires human review; it does not issue a vehicle command.' : scenario === 'obstacle' ? 'Simulation: a new obstacle overlaps the route corridor. SageWeave has generated a preview only. The alternative path must be reviewed in the vehicle’s authorised control system.' : system.explanation
  return <div className="space-y-3 p-4">
    <div className="border-2 border-ink bg-accent-yellow/20 p-4 shadow-hard-sm">
      <div className="flex items-center gap-2"><Info size={16} /><p className="font-mono text-[9px] font-bold uppercase tracking-widest">What is happening?</p></div>
      <p className="mt-3 text-sm leading-6 text-ink">{explanation}</p>
    </div>
    <div className="border border-ink p-3">
      <p className="font-mono text-[8px] font-bold uppercase tracking-widest text-ink-muted">Evidence used</p>
      <div className="mt-2 space-y-2 text-xs">
        <div className="flex justify-between gap-2"><span>Navigation confidence</span><strong>{scenario === 'gps' ? '48' : system.navigation.confidence}%</strong></div>
        <div className="flex justify-between gap-2"><span>Mission state</span><strong>{scenario === 'obstacle' ? 'Preview reroute' : system.mission.state}</strong></div>
        <div className="flex justify-between gap-2"><span>Communication</span><strong>{scenario === 'link' ? 'Simulated loss' : system.online ? system.communication.protocol : 'Offline'}</strong></div>
      </div>
    </div>
    <div className={cx('border-2 p-3', system.alerts.some((alert) => alert.humanReview) || scenario !== 'none' ? 'border-accent-red bg-[#ffd9d5]' : 'border-[#2b7a45] bg-[#dfeee2]')}>
      <div className="flex items-start gap-2">{system.alerts.some((alert) => alert.humanReview) || scenario !== 'none' ? <ShieldAlert size={17} className="shrink-0 text-accent-red" /> : <ShieldCheck size={17} className="shrink-0 text-[#2b7a45]" />}<div><p className="font-mono text-[9px] font-bold uppercase">{system.alerts.some((alert) => alert.humanReview) || scenario !== 'none' ? 'Safety / Human Review Required' : 'Monitoring-only state'}</p><p className="mt-1 text-xs leading-5">Recommendations and mission actions are previews. This dashboard has no direct vehicle-control command path.</p></div></div>
    </div>
    <button disabled className="btn btn-outline w-full cursor-not-allowed justify-center opacity-50" title="A future authorised adapter may connect a human override workflow">Human override · not connected</button>
  </div>
}

function MissionPanel({ system, onPreview }: { system: AutonomySystem; onPreview: () => void }) {
  const checkpoints = Array.from({ length: system.mission.total }, (_, index) => index + 1)
  return <div className="grid min-h-[420px] gap-4 p-4 lg:grid-cols-[1.15fr_.85fr]">
    <div className="border border-ink p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Current mission</p><h2 className="mt-1 font-heading text-xl font-bold">{system.mission.name}</h2></div><StatusBadge tone={system.mission.state.includes('lost') ? 'critical' : system.mission.state.includes('Hold') || system.mission.state.includes('Rerout') ? 'warning' : 'healthy'}>{system.mission.state}</StatusBadge></div>
      <div className="mt-5"><div className="flex justify-between font-mono text-[9px]"><span>Mission progress</span><strong>{system.mission.progress}%</strong></div><div className="mt-2 h-3 border border-ink bg-paper-dim"><div className="h-full bg-accent-blue" style={{ width: `${system.mission.progress}%` }} /></div></div>
      <div className="mt-5 grid grid-cols-2 gap-3"><div className="bg-paper-dim p-3"><p className="font-mono text-[8px] uppercase text-ink-muted">Current task</p><p className="mt-1 text-sm font-semibold">{system.mission.currentTask}</p></div><div className="bg-paper-dim p-3"><p className="font-mono text-[8px] uppercase text-ink-muted">Next action</p><p className="mt-1 text-sm font-semibold">{system.mission.nextAction}</p></div></div>
      <div className="mt-5"><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Checkpoints</p><div className="mt-2 flex flex-wrap gap-2">{checkpoints.map((checkpoint) => <span key={checkpoint} className={cx('grid h-8 w-8 place-items-center border font-mono text-[8px] font-bold', checkpoint <= system.mission.completed ? 'border-[#2b7a45] bg-[#dfeee2] text-[#215f37]' : checkpoint === system.mission.completed + 1 ? 'border-accent-yellow bg-accent-yellow' : 'border-ink/30 bg-paper-dim text-ink-muted')}>{checkpoint <= system.mission.completed ? <CheckCircle2 size={13} /> : checkpoint}</span>)}</div></div>
    </div>
    <div className="space-y-4"><div className="border border-ink p-4"><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Mission forecast</p><dl className="mt-3 space-y-3 text-sm"><div className="flex justify-between border-b border-ink/15 pb-2"><dt>ETA</dt><dd className="font-mono font-bold">{system.mission.eta}</dd></div><div className="flex justify-between border-b border-ink/15 pb-2"><dt>Completed</dt><dd className="font-mono font-bold">{system.mission.completed} / {system.mission.total}</dd></div><div className="flex justify-between"><dt>Autonomy mode</dt><dd className="font-mono font-bold">{system.autonomyMode}</dd></div></dl></div>
      <button onClick={onPreview} className="btn btn-yellow w-full justify-center"><Eye size={13} />Preview next action</button>
      <div className="border-2 border-accent-red bg-[#ffd9d5] p-3"><p className="font-mono text-[9px] font-bold uppercase text-accent-red">Preview only</p><p className="mt-1 text-xs leading-5">Mission replay and proposed actions never alter a real system from this dashboard.</p></div>
    </div>
  </div>
}

function NavigationPanel({ system, scenario }: { system: AutonomySystem; scenario: SimulationScenario }) {
  const fusion = system.type === 'uav' ? ['GPS / RTK', 'IMU', 'Compass', 'Visual SLAM'] : system.type === 'rover' ? ['LiDAR', 'Wheel odometry', 'IMU', 'Depth camera'] : system.type === 'surface' ? ['GPS', 'Compass', 'Marine radar', 'IMU'] : system.type === 'underwater' ? ['DVL', 'IMU', 'Pressure', 'Sonar'] : ['Fixed position', 'Clock sync', 'Gateway health', 'Peer agreement']
  return <div className="grid min-h-[420px] gap-4 p-4 lg:grid-cols-[.85fr_1.15fr]">
    <div className="border-2 border-ink p-5"><div className="flex items-center justify-between"><div><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Fused confidence</p><p className="mt-1 font-heading text-4xl font-bold">{scenario === 'gps' ? 48 : system.navigation.confidence}<span className="text-lg">%</span></p></div><Compass size={42} className={scenario === 'gps' || system.navigation.confidence < 75 ? 'text-[#b26d00]' : 'text-[#2b7a45]'} /></div><MetricBar value={scenario === 'gps' ? 48 : system.navigation.confidence} tone={scenario === 'gps' || system.navigation.confidence < 75 ? 'warning' : 'healthy'} /><div className="mt-5 grid grid-cols-3 gap-2 text-center"><div className="bg-paper-dim p-2"><p className="font-mono text-[7px] text-ink-muted">ACCURACY</p><strong className="text-xs">{scenario === 'gps' ? '± 8.7 m' : system.navigation.accuracy}</strong></div><div className="bg-paper-dim p-2"><p className="font-mono text-[7px] text-ink-muted">DRIFT</p><strong className="text-xs">{scenario === 'gps' ? '2.1 m/min' : system.navigation.drift}</strong></div><div className="bg-paper-dim p-2"><p className="font-mono text-[7px] text-ink-muted">LATENCY</p><strong className="text-xs">{system.navigation.latency}</strong></div></div></div>
    <div className="border border-ink"><div className="border-b border-ink p-3"><p className="font-mono text-[9px] font-bold uppercase tracking-widest">Sensor fusion inputs</p></div><div className="divide-y divide-ink/20">{fusion.map((name, index) => { const sensor = system.sensors.find((item) => item.name.toLowerCase().includes(name.split(' ')[0].toLowerCase())); const degraded = (scenario === 'gps' && name.includes('GPS')) || sensor?.state === 'warning' || sensor?.state === 'critical' || sensor?.state === 'offline'; const confidence = scenario === 'gps' && name.includes('GPS') ? 31 : sensor?.confidence ?? Math.max(60, system.navigation.confidence - index * 3); return <div key={name} className="p-3"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold">{name}</p><p className="font-mono text-[8px] text-ink-muted">{degraded ? 'Degraded input · reduced fusion weight' : 'Healthy · contributing to solution'}</p></div><StatusBadge tone={degraded ? 'warning' : 'healthy'}>{confidence}%</StatusBadge></div><div className="mt-2"><MetricBar value={confidence} tone={degraded ? 'warning' : 'healthy'} /></div></div>})}</div></div>
  </div>
}

function SensorsPanel({ system }: { system: AutonomySystem }) {
  return <div className="grid min-h-[420px] auto-rows-min gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{system.sensors.map((sensor, index) => { const icons = [Radio, Camera, Compass, Thermometer, Droplets]; const Icon = icons[index % icons.length]; return <div key={sensor.name} className="border border-ink bg-paper-bright p-4 shadow-hard-sm"><div className="flex items-start justify-between"><span className={cx('grid h-9 w-9 place-items-center border', STATUS_STYLES[sensor.state])}><Icon size={16} /></span><StatusBadge tone={sensor.state}>{sensor.state}</StatusBadge></div><h3 className="mt-4 font-heading text-base font-bold">{sensor.name}</h3><p className="mt-1 font-mono text-[10px] font-bold">{sensor.value}</p><p className="mt-1 font-mono text-[8px] text-ink-muted">Source · {sensor.source}</p><div className="mt-4 flex justify-between font-mono text-[8px]"><span>Confidence</span><strong>{sensor.confidence}%</strong></div><div className="mt-1"><MetricBar value={sensor.confidence} tone={sensor.state} /></div></div>})}</div>
}

function HealthPanel({ system }: { system: AutonomySystem }) {
  const metrics = [
    { label: 'Power reserve', value: system.power.level, detail: `${system.power.source} · ${system.power.remaining}`, icon: Battery, tone: system.power.level < 25 ? 'critical' as const : system.power.level < 60 ? 'warning' as const : 'healthy' as const },
    { label: 'Compute usage', value: system.vehicleHealth.compute, detail: `Edge compute · ${system.vehicleHealth.temperature}`, icon: Cpu, tone: system.vehicleHealth.compute > 85 ? 'warning' as const : 'healthy' as const },
    { label: 'Storage usage', value: system.vehicleHealth.storage, detail: 'Logs and sensor capture', icon: HardDrive, tone: system.vehicleHealth.storage > 85 ? 'warning' as const : 'healthy' as const },
  ]
  return <div className="grid min-h-[420px] gap-4 p-4 lg:grid-cols-[1fr_.9fr]">
    <div className="space-y-3">{metrics.map(({ label, value, detail, icon: Icon, tone }) => <div key={label} className="border border-ink p-4"><div className="flex items-center gap-3"><span className={cx('grid h-9 w-9 place-items-center border', STATUS_STYLES[tone])}><Icon size={17} /></span><div className="min-w-0 flex-1"><div className="flex justify-between"><p className="text-sm font-semibold">{label}</p><strong className="font-mono text-xs">{value}%</strong></div><p className="font-mono text-[8px] text-ink-muted">{detail}</p><div className="mt-2"><MetricBar value={value} tone={tone} /></div></div></div></div>)}</div>
    <div className="border border-ink"><div className="border-b border-ink p-3"><p className="font-mono text-[9px] font-bold uppercase tracking-widest">Platform-specific health</p></div><div className="grid grid-cols-2">{system.platformMetrics.map((metric) => <div key={metric.label} className="border-b border-r border-ink/20 p-3"><p className="font-mono text-[7px] uppercase text-ink-muted">{metric.label}</p><p className={cx('mt-1 text-xs font-semibold', metric.state === 'critical' && 'text-accent-red', metric.state === 'warning' && 'text-[#8b5900]')}>{metric.value}</p></div>)}</div><div className="p-3"><p className="font-mono text-[8px] uppercase text-ink-muted">Maintenance</p><p className="mt-1 text-xs font-semibold">{system.vehicleHealth.maintenance}</p></div></div>
  </div>
}

function CommunicationPanel({ system, scenario }: { system: AutonomySystem; scenario: SimulationScenario }) {
  const offline = !system.online || scenario === 'link'
  const items = [
    { label: 'Telemetry rate', value: offline ? '0 Hz' : system.communication.rate, percent: offline ? 0 : 88 },
    { label: 'Signal strength', value: offline ? 'No signal' : `${system.communication.signal}%`, percent: offline ? 0 : system.communication.signal },
    { label: 'Latency', value: offline ? '—' : `${system.communication.latency} ms`, percent: offline ? 0 : Math.max(5, 100 - system.communication.latency / 3) },
    { label: 'Packet delivery', value: offline ? '0%' : `${(100 - system.communication.packetLoss).toFixed(1)}%`, percent: offline ? 0 : 100 - system.communication.packetLoss },
  ]
  return <div className="grid min-h-[420px] gap-4 p-4 lg:grid-cols-[.75fr_1.25fr]"><div className={cx('border-2 p-5', offline ? 'border-accent-red bg-[#ffd9d5]' : 'border-[#2b7a45] bg-[#dfeee2]')}><div className="flex items-center gap-3">{offline ? <WifiOff size={32} className="text-accent-red" /> : <Wifi size={32} className="text-[#2b7a45]" />}<div><p className="font-mono text-[8px] uppercase tracking-widest">Connection</p><p className="font-heading text-xl font-bold">{offline ? 'Offline / stale' : 'Connected'}</p></div></div><p className="mt-5 font-mono text-[9px]">{system.communication.protocol}</p><p className="mt-1 text-xs">Last seen · {scenario === 'link' ? 'simulated timeout' : system.communication.lastSeen}</p><div className="mt-5 border-t border-current/20 pt-3 text-xs leading-5">{offline ? 'Values remain visible as historical data and are clearly marked stale. Human review is required before relying on the last reported state.' : 'Telemetry is arriving inside the configured rate and packet-loss limits.'}</div></div><div className="grid gap-3 sm:grid-cols-2">{items.map((item) => <div key={item.label} className="border border-ink p-4"><p className="font-mono text-[8px] uppercase text-ink-muted">{item.label}</p><p className="mt-2 font-heading text-2xl font-bold">{item.value}</p><div className="mt-3"><MetricBar value={item.percent} tone={offline ? 'critical' : item.percent < 70 ? 'warning' : 'healthy'} /></div></div>)}</div></div>
}

function RiskPanel({ system, scenario }: { system: AutonomySystem; scenario: SimulationScenario }) {
  const synthetic: AutonomyAlert[] = scenario === 'gps' ? [{ id: 'sim-gps', severity: 'critical', title: 'Simulated GPS degradation', why: 'Injected horizontal accuracy exceeded 8 m and GPS latency increased above 600 ms.', action: 'Keep the mission in preview and review alternate navigation sources.', humanReview: true }] : scenario === 'link' ? [{ id: 'sim-link', severity: 'critical', title: 'Simulated telemetry loss', why: 'The digital twin stopped sending heartbeats for the configured timeout period.', action: 'Review the documented link-loss procedure. No command will be sent.', humanReview: true }] : scenario === 'obstacle' ? [{ id: 'sim-obstacle', severity: 'critical', title: 'Simulated obstacle intersects route', why: 'The injected object overlaps the planned corridor by 2.8 m.', action: 'Inspect the avoidance preview and require human approval outside this dashboard.', humanReview: true }] : []
  const alerts = [...synthetic, ...system.alerts]
  return <div className="space-y-3 p-3">{alerts.length ? alerts.map((alert) => <article key={alert.id} className={cx('border-2 p-3', STATUS_STYLES[alert.severity])}><div className="flex items-start gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold">{alert.title}</h3>{alert.humanReview && <span className="border border-current px-1.5 py-0.5 font-mono text-[7px] font-bold uppercase">Human review required</span>}</div><div className="mt-3 bg-paper-bright/70 p-2"><p className="font-mono text-[8px] font-bold uppercase">Why?</p><p className="mt-1 text-xs leading-5">{alert.why}</p></div><div className="mt-2"><p className="font-mono text-[8px] font-bold uppercase">Recommended action</p><p className="mt-1 text-xs leading-5">{alert.action}</p></div></div></div></article>) : <div className="grid min-h-[260px] place-items-center p-5 text-center"><div><CheckCircle2 size={30} className="mx-auto text-[#2b7a45]" /><h3 className="mt-3 font-heading text-lg font-bold">No active risks</h3><p className="mt-1 text-xs text-ink-muted">All monitored values are inside configured boundaries.</p></div></div>}</div>
}

function buildSeries(base: number, tick: number, amplitude: number) {
  return Array.from({ length: 28 }, (_, index) => base + Math.sin((index + tick) / 3) * amplitude + Math.cos(index / 5) * amplitude * 0.35)
}

function TelemetryChart({ label, value, unit, values, colour }: { label: string; value: string; unit: string; values: number[]; colour: string }) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const points = values.map((sample, index) => `${(index / (values.length - 1)) * 300},${74 - ((sample - min) / Math.max(1, max - min)) * 58}`).join(' ')
  return <div className="min-w-[230px] flex-1 border-r border-ink/20 p-3 last:border-r-0"><div className="flex items-end justify-between"><div><p className="font-mono text-[7px] uppercase tracking-widest text-ink-muted">{label}</p><p className="mt-1 font-heading text-xl font-bold">{value} <span className="font-mono text-[8px] font-normal">{unit}</span></p></div><span className="font-mono text-[7px] text-ink-muted">LIVE · 30s</span></div><svg viewBox="0 0 300 82" className="mt-2 h-16 w-full" preserveAspectRatio="none"><line x1="0" y1="75" x2="300" y2="75" stroke="rgb(var(--ink-rgb))" strokeOpacity=".2" /><line x1="0" y1="40" x2="300" y2="40" stroke="rgb(var(--ink-rgb))" strokeOpacity=".1" /><polyline points={points} fill="none" stroke={colour} strokeWidth="3" vectorEffect="non-scaling-stroke" /></svg></div>
}

function TelemetryPanel({ system, tick }: { system: AutonomySystem; tick: number }) {
  return <div className="flex h-full min-h-[170px] overflow-x-auto"><TelemetryChart label="Navigation confidence" value={`${system.navigation.confidence}`} unit="%" values={buildSeries(system.navigation.confidence, tick, 4)} colour="#0055ff" /><TelemetryChart label="Power reserve" value={`${system.power.level}`} unit="%" values={buildSeries(system.power.level, tick, 2.3)} colour="#2b7a45" /><TelemetryChart label="Link latency" value={`${system.communication.latency}`} unit="ms" values={buildSeries(system.communication.latency || 150, tick, 18)} colour="#c47d00" /><TelemetryChart label="Ground speed" value={`${system.velocity.speed}`} unit={system.velocity.unit} values={buildSeries(system.velocity.speed, tick, Math.max(.1, system.velocity.speed * .12))} colour="#e63b2e" /></div>
}

function TimelinePanel({ system, replayIndex, setReplayIndex }: { system: AutonomySystem; replayIndex: number; setReplayIndex: (value: number) => void }) {
  const icons = { mission: Route, sensor: Radio, mode: Settings2, alert: AlertTriangle }
  return <div className="grid h-full min-h-[180px] grid-cols-[1fr_220px]"><div className="overflow-y-auto p-3"><div className="relative ml-3 border-l-2 border-ink/20 pl-5">{system.events.map((event, index) => { const Icon = icons[event.kind]; return <button key={`${event.time}-${event.title}`} onClick={() => setReplayIndex(index)} className={cx('relative block w-full border-b border-ink/15 py-2 text-left last:border-0', replayIndex === index && 'bg-accent-yellow/20')}><span className="absolute -left-[29px] top-3 grid h-4 w-4 place-items-center rounded-full border border-ink bg-paper-bright"><Icon size={9} /></span><div className="flex gap-3"><span className="font-mono text-[8px] text-ink-muted">{event.time}</span><div><p className="text-xs font-semibold">{event.title}</p><p className="mt-0.5 text-[11px] text-ink-dim">{event.detail}</p></div></div></button>})}</div></div><div className="border-l border-ink bg-paper-dim p-3"><p className="font-mono text-[8px] font-bold uppercase tracking-widest">Historical replay</p><p className="mt-2 text-xs leading-5">Selected events update the preview only. Replay never transmits to a system.</p><input aria-label="Replay event" type="range" min="0" max={Math.max(0, system.events.length - 1)} value={replayIndex} onChange={(event) => setReplayIndex(Number(event.target.value))} className="mt-4 w-full accent-[#1a1a1a]" /><div className="mt-3 flex items-center gap-2 font-mono text-[8px]"><Play size={11} />{system.events[replayIndex]?.time ?? 'No events'}</div></div></div>
}

function ProtocolPanel({ system }: { system: AutonomySystem }) {
  const source = system.type === 'uav' ? 'GPS · IMU · Thermal' : system.type === 'rover' ? 'LiDAR · Encoders · Camera' : system.type === 'surface' ? 'Radar · GPS · Water probe' : system.type === 'underwater' ? 'Sonar · DVL · Pressure' : 'Gas · Temperature · PM2.5'
  const edge = system.type === 'fixed' ? 'ESP32 / Raspberry Pi' : system.type === 'rover' ? 'Jetson + MCU' : 'Autopilot / Edge computer'
  const nodes = [source, edge, system.communication.protocol, 'Navigation / Rules Engine', 'SageWeave Dashboard']
  return <div className="min-h-[430px] p-5"><div className="border-2 border-ink p-4"><p className="font-mono text-[9px] font-bold uppercase tracking-widest">Live data path · {system.callsign}</p><div className="mt-6 flex flex-col items-stretch justify-center gap-2 xl:flex-row xl:items-center">{nodes.map((node, index) => <div key={node} className="contents"><div className={cx('flex min-h-20 flex-1 items-center justify-center border-2 border-ink p-3 text-center shadow-hard-sm', index === nodes.length - 1 ? 'bg-accent-yellow' : 'bg-paper-bright')}><div><p className="font-mono text-[8px] uppercase text-ink-muted">{index === 0 ? 'Sensors' : index === 1 ? 'Edge' : index === 2 ? 'Transport' : index === 3 ? 'Processing' : 'Learning + monitoring'}</p><p className="mt-1 text-xs font-bold">{node}</p></div></div>{index < nodes.length - 1 && <ChevronRight size={18} className="mx-auto shrink-0 rotate-90 xl:rotate-0" />}</div>)}</div></div>
    <div className="mt-5 grid gap-4 lg:grid-cols-2"><div className="border border-ink p-4"><p className="font-mono text-[8px] font-bold uppercase tracking-widest">Trace into SageWeave</p><p className="mt-2 text-xs leading-5 text-ink-dim">Connect telemetry topics and message fields to their parser, documentation, code symbols, and saved explanations.</p><div className="mt-4 flex flex-wrap gap-2"><Link to="/explorer" className="btn btn-outline px-3 py-2 text-[8px]"><Code2 size={12} />Open code</Link><Link to="/docs" className="btn btn-outline px-3 py-2 text-[8px]"><BookOpen size={12} />Open docs</Link><Link to="/self-learning" className="btn btn-yellow px-3 py-2 text-[8px]"><Eye size={12} />Learn protocol</Link></div></div><div className="border border-ink p-4"><p className="font-mono text-[8px] font-bold uppercase tracking-widest">Future adapter boundary</p><div className="mt-3 flex flex-wrap gap-1.5">{['MAVLink', 'ROS 2', 'MQTT', 'Serial', 'Arduino', 'ESP32', 'Raspberry Pi', 'REST', 'WebSocket'].map((adapter) => <span key={adapter} className="border border-ink bg-paper-dim px-2 py-1 font-mono text-[8px]">{adapter}</span>)}</div><p className="mt-3 text-xs leading-5 text-ink-dim">Adapters normalize incoming messages into the shared autonomy data model; monitoring UI remains platform-independent.</p></div></div>
  </div>
}

type SimulationScenario = 'none' | 'gps' | 'link' | 'obstacle'

function SimulationPanel({ running, setRunning, scenario, setScenario, tick, reset }: { running: boolean; setRunning: (value: boolean) => void; scenario: SimulationScenario; setScenario: (value: SimulationScenario) => void; tick: number; reset: () => void }) {
  const scenarios: Array<{ id: Exclude<SimulationScenario, 'none'>; title: string; detail: string; icon: typeof MapIcon }> = [
    { id: 'gps', title: 'GPS degradation', detail: 'Increase drift, latency, and position uncertainty.', icon: Compass },
    { id: 'link', title: 'Telemetry loss', detail: 'Stop heartbeats and mark incoming data stale.', icon: WifiOff },
    { id: 'obstacle', title: 'Obstacle event', detail: 'Place an object inside the planned corridor.', icon: AlertTriangle },
  ]
  return <div className="grid min-h-[430px] gap-4 p-4 lg:grid-cols-[.75fr_1.25fr]"><div className="border-2 border-ink bg-paper-dim p-5"><div className="flex items-center gap-3"><Box size={30} /><div><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Digital twin</p><h2 className="font-heading text-xl font-bold">Simulation mode</h2></div></div><div className="mt-5 grid grid-cols-2 gap-2"><button onClick={() => setRunning(!running)} className="btn btn-yellow justify-center px-3">{running ? <Pause size={13} /> : <Play size={13} />}{running ? 'Pause' : 'Run'}</button><button onClick={reset} className="btn btn-outline justify-center px-3"><RotateCcw size={13} />Reset</button></div><div className="mt-5 border border-ink bg-paper-bright p-3 font-mono text-[9px]"><div className="flex justify-between"><span>Clock</span><strong>T+{String(tick).padStart(3, '0')}s</strong></div><div className="mt-2 flex justify-between"><span>Scenario</span><strong>{scenario === 'none' ? 'Nominal' : scenario}</strong></div><div className="mt-2 flex justify-between"><span>Hardware link</span><strong className="text-accent-red">Disabled</strong></div></div><p className="mt-4 text-xs leading-5 text-ink-dim">All values on this page are isolated mock telemetry. There is no vehicle command interface.</p></div><div><p className="mb-3 font-mono text-[9px] font-bold uppercase tracking-widest">Failure injection</p><div className="grid gap-3 sm:grid-cols-3">{scenarios.map(({ id, title, detail, icon: Icon }) => <button key={id} onClick={() => setScenario(scenario === id ? 'none' : id)} className={cx('border-2 p-4 text-left shadow-hard-sm transition-transform hover:-translate-y-0.5', scenario === id ? 'border-accent-red bg-[#ffd9d5]' : 'border-ink bg-paper-bright')}><Icon size={20} /><p className="mt-4 text-sm font-bold">{title}</p><p className="mt-1 text-xs leading-5 text-ink-dim">{detail}</p><span className="mt-4 inline-block font-mono text-[8px] font-bold uppercase">{scenario === id ? 'Active · click to clear' : 'Simulate'}</span></button>)}</div><div className="mt-4 border-2 border-accent-red bg-[#ffd9d5] p-3"><div className="flex items-start gap-2"><ShieldAlert size={16} className="mt-0.5 shrink-0 text-accent-red" /><div><p className="font-mono text-[9px] font-bold uppercase">Safety / Human Review Required</p><p className="mt-1 text-xs leading-5">Simulated recommendations are explanatory previews. Never copy an action to a live system without the authorised operator workflow and safety review.</p></div></div></div></div></div>
}

function AutonomyEmptyState({ loadDemo }: { loadDemo: () => void }) {
  return <div className="grid h-full place-items-center overflow-auto p-6"><div className="max-w-2xl border-2 border-dashed border-ink/40 bg-paper-bright p-8 text-center shadow-hard-sm"><Navigation size={42} className="mx-auto text-ink-muted" /><p className="mt-4 font-mono text-[9px] font-bold uppercase tracking-widest text-ink-muted">AutoNav</p><h1 className="mt-2 font-heading text-2xl font-bold">No systems configured</h1><div className="mx-auto mt-4 inline-flex border-2 border-ink bg-paper-dim px-5 py-2 font-mono text-lg font-bold">NULL</div><p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-ink-dim">No live or recorded autonomy data is available. Position, health, mission, sensor, alert, and fleet values remain NULL until a MAVLink, ROS 2, MQTT, serial, REST, or WebSocket adapter supplies telemetry.</p><button onClick={loadDemo} className="btn btn-yellow mt-6"><Play size={13} />Enable Demo Mode</button><p className="mt-4 font-mono text-[8px] leading-4 text-ink-muted">Demo Mode is isolated, clearly labelled, and cannot transmit commands to hardware.</p></div></div>
}

export function AutonomyPage() {
  const { enabled: demoMode, setEnabled: setDemoMode } = useDemoMode()
  const systems = demoMode ? DEMO_SYSTEMS : []
  const [selectedId, setSelectedId] = useState(DEMO_SYSTEMS[0].id)
  const [workspace, setWorkspace] = useProjectScopedState<AutonomyWorkspaceState>('autonomy-layout-v1', DEFAULT_WORKSPACE)
  const [focusedPanel, setFocusedPanel] = useState<PanelId>('map')
  const [panelMenuOpen, setPanelMenuOpen] = useState(false)
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false)
  const [simulationRunning, setSimulationRunning] = useState(true)
  const [simulationScenario, setSimulationScenario] = useState<SimulationScenario>('none')
  const [tick, setTick] = useState(0)
  const [replayIndex, setReplayIndex] = useState(0)
  const [previewOpen, setPreviewOpen] = useState(false)

  const selected = systems.find((system) => system.id === selectedId) ?? systems[0]

  useEffect(() => {
    if (!simulationRunning || !systems.length) return
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [simulationRunning, systems.length])

  useEffect(() => setReplayIndex(0), [selectedId])

  const panelsIn = (zone: DockZone) => PANEL_IDS.filter((id) => workspace.placements[id] === zone)

  const activatePanel = (zone: DockZone, panel: PanelId) => {
    setFocusedPanel(panel)
    setWorkspace((current) => ({ ...current, active: { ...current.active, [zone]: panel }, collapsed: { ...current.collapsed, [zone]: false } }))
  }

  const closePanel = (panel: PanelId) => {
    const zone = workspace.placements[panel]
    setWorkspace((current) => {
      const placements = { ...current.placements, [panel]: 'closed' as const }
      const active = { ...current.active }
      if (zone !== 'closed' && active[zone] === panel) active[zone] = PANEL_IDS.find((id) => placements[id] === zone) ?? null
      return { ...current, placements, active }
    })
  }

  const openPanel = (panel: PanelId) => {
    const meta = getPanelMeta(panel)
    const currentZone = workspace.placements[panel]
    const zone = currentZone === 'closed' ? meta.defaultZone : currentZone
    setFocusedPanel(panel)
    setWorkspace((current) => ({ ...current, placements: { ...current.placements, [panel]: zone }, active: { ...current.active, [zone]: panel }, collapsed: { ...current.collapsed, [zone]: false } }))
  }

  const moveFocusedPanel = (zone: DockZone) => {
    setWorkspace((current) => ({ ...current, placements: { ...current.placements, [focusedPanel]: zone }, active: { ...current.active, [zone]: focusedPanel }, collapsed: { ...current.collapsed, [zone]: false } }))
    setLayoutMenuOpen(false)
  }

  const resetLayout = () => {
    setWorkspace(DEFAULT_WORKSPACE)
    setFocusedPanel('map')
    setLayoutMenuOpen(false)
  }

  const toggleCollapsed = (zone: DockZone) => setWorkspace((current) => ({ ...current, collapsed: { ...current.collapsed, [zone]: !current.collapsed[zone] } }))

  const renderPanel = (panel: PanelId) => {
    if (!selected) return null
    switch (panel) {
      case 'fleet': return <FleetPanel systems={systems} selectedId={selected.id} onSelect={setSelectedId} />
      case 'map': return <FleetGlobe systems={systems} selected={selected} tick={tick} onSelect={setSelectedId} />
      case 'explanation': return <ExplanationPanel system={selected} scenario={simulationScenario} />
      case 'mission': return <MissionPanel system={selected} onPreview={() => setPreviewOpen(true)} />
      case 'navigation': return <NavigationPanel system={selected} scenario={simulationScenario} />
      case 'sensors': return <SensorsPanel system={selected} />
      case 'health': return <HealthPanel system={selected} />
      case 'communication': return <CommunicationPanel system={selected} scenario={simulationScenario} />
      case 'risk': return <RiskPanel system={selected} scenario={simulationScenario} />
      case 'telemetry': return <TelemetryPanel system={selected} tick={tick} />
      case 'timeline': return <TimelinePanel system={selected} replayIndex={replayIndex} setReplayIndex={setReplayIndex} />
      case 'protocol': return <ProtocolPanel system={selected} />
      case 'simulation': return <SimulationPanel running={simulationRunning} setRunning={setSimulationRunning} scenario={simulationScenario} setScenario={setSimulationScenario} tick={tick} reset={() => { setTick(0); setSimulationScenario('none') }} />
    }
  }

  const dock = (zone: DockZone) => {
    const panels = panelsIn(zone)
    if (!panels.length) return null
    if (workspace.collapsed[zone]) return <CollapsedDock zone={zone} count={panels.length} expand={() => toggleCollapsed(zone)} />
    return <DockTabs zone={zone} panels={panels} active={workspace.active[zone]} collapsed={false} onActivate={(panel) => activatePanel(zone, panel)} onClose={closePanel} onCollapse={() => toggleCollapsed(zone)} render={renderPanel} />
  }

  return <AppShell topbarTitle="AutoNav">
    <div className="flex h-full min-h-0 flex-col bg-paper">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b-2 border-ink bg-paper-bright px-3 py-2">
        <div className="mr-2"><p className="font-mono text-[8px] font-bold uppercase tracking-[0.18em] text-ink-muted">Autonomy Mission Control</p><p className="font-heading text-sm font-bold">Learning + monitoring workspace</p></div>
        {selected && <>
          <div className="h-8 w-px bg-ink/20" />
          <div className="min-w-28"><p className="font-mono text-[7px] uppercase text-ink-muted">System</p><p className="text-xs font-bold">{selected.name}</p></div>
          <StatusBadge tone={selected.online && simulationScenario !== 'link' ? healthTone(selected) : 'offline'}>{selected.online && simulationScenario !== 'link' ? <Wifi size={9} /> : <WifiOff size={9} />}{selected.online && simulationScenario !== 'link' ? 'Connected' : 'Offline'}</StatusBadge>
          <div className="hidden min-w-24 md:block"><p className="font-mono text-[7px] uppercase text-ink-muted">Autonomy mode</p><p className="text-xs font-bold">{selected.autonomyMode}</p></div>
          <div className="hidden min-w-28 lg:block"><p className="font-mono text-[7px] uppercase text-ink-muted">Current mission</p><p className="max-w-40 truncate text-xs font-bold">{selected.mission.name}</p></div>
          <StatusBadge tone={selected.alerts.some((alert) => alert.humanReview) || simulationScenario !== 'none' ? 'critical' : 'healthy'}><ShieldCheck size={9} />{selected.alerts.some((alert) => alert.humanReview) || simulationScenario !== 'none' ? 'Review required' : 'Safety monitored'}</StatusBadge>
          <span className="hidden font-mono text-[8px] text-ink-muted xl:inline">Telemetry · {selected.online && simulationScenario !== 'link' ? `${tick % 2}s ago` : selected.communication.lastSeen}</span>
        </>}
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden border border-accent-red bg-[#ffd9d5] px-2 py-1 font-mono text-[8px] font-bold uppercase text-accent-red 2xl:inline">Monitoring only · no control link</span>
          <div className="relative"><button onClick={() => { setPanelMenuOpen(!panelMenuOpen); setLayoutMenuOpen(false) }} className="btn btn-outline px-3 py-2 text-[8px]"><LayoutDashboard size={12} />Panels</button>{panelMenuOpen && <><button aria-label="Close panels menu" onClick={() => setPanelMenuOpen(false)} className="fixed inset-0 z-40 cursor-default" /><div className="absolute right-0 top-[calc(100%+6px)] z-50 w-64 border-2 border-ink bg-paper-bright p-2 shadow-hard-sm"><p className="px-2 py-1 font-mono text-[8px] font-bold uppercase tracking-widest">Workspace panels</p>{PANEL_META.map((panel) => { const Icon = panel.icon; const open = workspace.placements[panel.id] !== 'closed'; return <button key={panel.id} onClick={() => { open ? closePanel(panel.id) : openPanel(panel.id); setPanelMenuOpen(false) }} className="flex w-full items-center gap-2 px-2 py-2 text-left hover:bg-paper-dim"><Icon size={13} /><span className="flex-1 text-xs">{panel.title}</span><span className={cx('h-2 w-2 rounded-full', open ? 'bg-[#2b7a45]' : 'bg-ink-muted')} /></button>})}</div></>}</div>
          <div className="relative"><button onClick={() => { setLayoutMenuOpen(!layoutMenuOpen); setPanelMenuOpen(false) }} className="btn btn-yellow px-3 py-2 text-[8px]"><SlidersHorizontal size={12} />Layout<ChevronDown size={11} /></button>{layoutMenuOpen && <><button aria-label="Close layout menu" onClick={() => setLayoutMenuOpen(false)} className="fixed inset-0 z-40 cursor-default" /><div className="absolute right-0 top-[calc(100%+6px)] z-50 w-64 border-2 border-ink bg-paper-bright p-3 shadow-hard-sm"><p className="font-mono text-[8px] font-bold uppercase tracking-widest">Move active panel</p><p className="mt-1 truncate text-xs text-ink-dim">{getPanelMeta(focusedPanel).title}</p><div className="mt-3 grid grid-cols-2 gap-1">{(['left', 'center', 'right', 'top', 'bottom'] as DockZone[]).map((zone) => <button key={zone} onClick={() => moveFocusedPanel(zone)} className={cx('border border-ink px-2 py-2 font-mono text-[8px] font-bold uppercase hover:bg-paper-dim', workspace.placements[focusedPanel] === zone && 'bg-accent-yellow')}>{zone}</button>)}</div><button onClick={resetLayout} className="btn btn-outline mt-3 w-full justify-center px-3 py-2 text-[8px]"><RotateCcw size={11} />Reset layout</button></div></>}</div>
          {demoMode && <span className="hidden border-2 border-accent-yellow bg-accent-yellow/20 px-2 py-2 font-mono text-[8px] font-bold uppercase sm:block">Simulated data</span>}
        </div>
      </div>

      {!systems.length || !selected ? <AutonomyEmptyState loadDemo={() => { setDemoMode(true); setSelectedId(DEMO_SYSTEMS[0].id) }} /> : <>
        {panelsIn('top').length > 0 && (workspace.collapsed.top ? dock('top') : <ResizableTopPanel>{dock('top')}</ResizableTopPanel>)}
        <div className="flex min-h-0 flex-1">
          {panelsIn('left').length > 0 && (workspace.collapsed.left ? dock('left') : <ResizableSidebar side="left" defaultWidth={286} minWidth={240} maxWidth={520} className="bg-paper-bright">{dock('left')}</ResizableSidebar>)}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-[240px] min-w-0 flex-1">{panelsIn('center').length > 0 ? dock('center') : <div className="grid h-full place-items-center"><button onClick={() => openPanel('map')} className="btn btn-yellow"><Globe2 size={13} />Open fleet globe</button></div>}</div>
            {panelsIn('bottom').length > 0 && (workspace.collapsed.bottom ? dock('bottom') : <ResizableBottomPanel defaultHeight={245} minHeight={150} maxHeight={520} className="bg-paper-bright">{dock('bottom')}</ResizableBottomPanel>)}
          </div>
          {panelsIn('right').length > 0 && (workspace.collapsed.right ? dock('right') : <ResizableSidebar side="right" defaultWidth={330} minWidth={275} maxWidth={560} className="bg-paper-bright">{dock('right')}</ResizableSidebar>)}
        </div>
      </>}

      {previewOpen && selected && <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4" role="dialog" aria-modal="true" aria-label="Simulated mission action preview"><div className="w-full max-w-xl border-2 border-ink bg-paper-bright p-5 shadow-hard"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[8px] font-bold uppercase tracking-widest text-ink-muted">Simulated action preview</p><h2 className="mt-1 font-heading text-xl font-bold">{selected.mission.nextAction}</h2></div><button onClick={() => setPreviewOpen(false)} className="border border-ink p-1.5 hover:bg-paper-dim" aria-label="Close preview"><X size={14} /></button></div><div className="mt-5 border border-ink bg-paper-dim p-4"><p className="font-mono text-[8px] font-bold uppercase">Expected result</p><p className="mt-2 text-sm leading-6">The digital twin advances to the next checkpoint using current navigation and environment estimates. No action is transmitted to {selected.name}.</p></div><div className="mt-4 border-2 border-accent-red bg-[#ffd9d5] p-3"><div className="flex items-start gap-2"><ShieldAlert size={16} className="mt-0.5 text-accent-red" /><div><p className="font-mono text-[9px] font-bold uppercase">Safety / Human Review Required</p><p className="mt-1 text-xs leading-5">Review navigation confidence, active alerts, and the authorised operating procedure before applying any equivalent action outside SageWeave.</p></div></div></div><div className="mt-5 flex justify-end gap-2"><button onClick={() => setPreviewOpen(false)} className="btn btn-outline">Close</button><button onClick={() => { setSimulationRunning(true); setTick((value) => value + 1); setPreviewOpen(false) }} className="btn btn-yellow"><Play size={13} />Run in digital twin</button></div></div></div>}
    </div>
  </AppShell>
}
