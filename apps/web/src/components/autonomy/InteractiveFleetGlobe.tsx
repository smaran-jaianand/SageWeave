import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent } from 'react'
import { Crosshair, Globe2, Minus, Plus, RotateCcw } from 'lucide-react'

export interface GlobeFleetAsset {
  id: string
  name: string
  callsign: string
  latitude: number
  longitude: number
  heading: number
  state: string
  tone: 'healthy' | 'warning' | 'critical' | 'offline'
}

interface GlobeView {
  latitude: number
  longitude: number
  zoom: number
}

interface ScreenPoint {
  x: number
  y: number
  depth: number
  visible: boolean
}

interface MarkerHit extends ScreenPoint {
  id: string
}

const LOCAL_LAYER_ZOOM = 2.35
const DEFAULT_VIEW: GlobeView = { latitude: 18, longitude: 78, zoom: 1 }
const TONE_COLOURS = { healthy: '#39a35a', warning: '#d48b12', critical: '#e63b2e', offline: '#747878' }
const IDLE_SPIN_DELAY_MS = 1400
const AUTO_ROTATE_DEGREES_PER_SECOND = 5

// Deliberately simplified land outlines keep the globe self-contained: no map
// tiles, WebGL context, network request, or large geographic dependency.
const LAND: Array<Array<[number, number]>> = [
  [[-169, 72], [-150, 68], [-142, 60], [-132, 57], [-126, 49], [-124, 42], [-117, 34], [-112, 28], [-101, 24], [-91, 18], [-84, 20], [-80, 27], [-80, 35], [-67, 45], [-60, 53], [-71, 58], [-85, 63], [-105, 69], [-133, 73], [-169, 72]],
  [[-82, 13], [-76, 8], [-70, 1], [-66, -9], [-62, -17], [-60, -28], [-65, -39], [-72, -52], [-77, -46], [-79, -29], [-82, -12], [-82, 13]],
  [[-54, 83], [-29, 82], [-19, 75], [-24, 65], [-44, 60], [-56, 68], [-54, 83]],
  [[-18, 36], [-7, 43], [7, 49], [19, 51], [31, 47], [38, 38], [32, 30], [35, 21], [42, 12], [43, 2], [39, -8], [32, -18], [26, -29], [18, -35], [10, -34], [3, -28], [-4, -17], [-8, -5], [-13, 8], [-18, 22], [-18, 36]],
  [[-10, 36], [1, 43], [13, 46], [23, 55], [40, 58], [57, 64], [79, 74], [108, 72], [134, 63], [153, 58], [168, 51], [165, 44], [147, 41], [128, 34], [120, 24], [105, 18], [98, 8], [87, 7], [79, 20], [72, 25], [65, 27], [58, 24], [53, 25], [48, 31], [42, 28], [37, 37], [28, 40], [17, 37], [8, 39], [-1, 37], [-10, 36]],
  [[44, 31], [51, 30], [56, 26], [55, 18], [50, 15], [44, 19], [42, 25], [44, 31]],
  [[68, 24], [76, 31], [89, 27], [96, 21], [91, 9], [80, 7], [74, 15], [68, 24]],
  [[95, 22], [104, 21], [108, 14], [115, 7], [118, 1], [111, -5], [103, 1], [98, 8], [95, 22]],
  [[129, 32], [141, 39], [145, 44], [142, 36], [134, 33], [129, 32]],
  [[112, -11], [122, -13], [132, -11], [145, -16], [153, -27], [151, -38], [139, -39], [130, -44], [118, -35], [113, -25], [112, -11]],
  [[47, -13], [50, -16], [49, -25], [45, -25], [43, -20], [47, -13]],
  [[166, -35], [178, -41], [173, -47], [166, -35]],
]

// Lightweight terrain seams give the self-contained land silhouettes a more
// useful tactical-readout appearance without a tile service or map SDK.
const TERRAIN_SEAMS: Array<Array<[number, number]>> = [
  [[-124, 49], [-108, 49], [-95, 49], [-82, 45], [-78, 35]],
  [[-103, 24], [-100, 35], [-97, 47], [-94, 55]],
  [[-73, 5], [-62, 0], [-57, -13], [-58, -26], [-64, -37]],
  [[-9, 36], [3, 42], [14, 46], [25, 45], [35, 39]],
  [[15, 51], [27, 50], [39, 54], [52, 56], [65, 58]],
  [[31, 39], [45, 42], [61, 43], [77, 42], [90, 39]],
  [[67, 25], [77, 24], [86, 22], [94, 20]],
  [[105, 43], [115, 40], [125, 40], [137, 43]],
  [[102, 2], [110, 7], [115, 13], [120, 19]],
  [[121, -24], [134, -25], [147, -30]],
]

let starSeed = 0x7f4a7c15
function nextStarValue() {
  starSeed = (starSeed * 1664525 + 1013904223) >>> 0
  return starSeed / 0x100000000
}

const STARFIELD = Array.from({ length: 88 }, () => ({
  x: nextStarValue(),
  y: nextStarValue(),
  radius: .35 + nextStarValue() * 1.1,
  alpha: .22 + nextStarValue() * .52,
}))

function radians(value: number) {
  return value * Math.PI / 180
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function wrapLongitude(value: number) {
  return ((value + 540) % 360) - 180
}

function globalPoint(latitude: number, longitude: number, view: GlobeView, width: number, height: number): ScreenPoint {
  const phi = radians(latitude)
  const phi0 = radians(view.latitude)
  const lambda = radians(longitude - view.longitude)
  const radius = Math.min(width, height) * 0.39 * view.zoom
  const x = Math.cos(phi) * Math.sin(lambda)
  const y = Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(lambda)
  const z = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lambda)
  return { x: width / 2 + x * radius, y: height / 2 - y * radius, depth: z, visible: z > 0 }
}

function localPoint(latitude: number, longitude: number, view: GlobeView, width: number, height: number): ScreenPoint {
  const scale = Math.min(width, height) * 28 * (view.zoom / 3)
  const longitudeScale = Math.max(0.25, Math.cos(radians(view.latitude)))
  return {
    x: width / 2 + (longitude - view.longitude) * longitudeScale * scale,
    y: height / 2 - (latitude - view.latitude) * scale,
    depth: 1,
    visible: true,
  }
}

function drawLine(context: CanvasRenderingContext2D, points: ScreenPoint[], colour: string, width: number, dash: number[] = []) {
  const visible = points.filter((point) => point.visible)
  if (visible.length < 2) return
  context.beginPath()
  context.moveTo(visible[0].x, visible[0].y)
  visible.slice(1).forEach((point) => context.lineTo(point.x, point.y))
  context.strokeStyle = colour
  context.lineWidth = width
  context.setLineDash(dash)
  context.stroke()
  context.setLineDash([])
}

function horizonIntersection(a: ScreenPoint, b: ScreenPoint): ScreenPoint {
  const ratio = a.depth / (a.depth - b.depth)
  return {
    x: a.x + (b.x - a.x) * ratio,
    y: a.y + (b.y - a.y) * ratio,
    depth: 0,
    visible: true,
  }
}

function drawHorizonAwareLine(context: CanvasRenderingContext2D, points: ScreenPoint[], colour: string, width: number, dash: number[] = []) {
  if (points.length < 2) return
  let previous = points[0]
  let active = false
  context.beginPath()
  if (previous.visible) {
    context.moveTo(previous.x, previous.y)
    active = true
  }

  for (let index = 1; index < points.length; index += 1) {
    const current = points[index]
    if (current.visible !== previous.visible) {
      const crossing = horizonIntersection(previous, current)
      if (previous.visible) {
        context.lineTo(crossing.x, crossing.y)
        active = false
      } else {
        context.moveTo(crossing.x, crossing.y)
        active = true
      }
    }
    if (current.visible) {
      if (!active) context.moveTo(current.x, current.y)
      else context.lineTo(current.x, current.y)
      active = true
    }
    previous = current
  }

  context.strokeStyle = colour
  context.lineWidth = width
  context.setLineDash(dash)
  context.stroke()
  context.setLineDash([])
}

function drawStarfield(context: CanvasRenderingContext2D, width: number, height: number, centerX: number, centerY: number, globeRadius: number) {
  STARFIELD.forEach((star) => {
    const x = star.x * width
    const y = star.y * height
    if (Math.hypot(x - centerX, y - centerY) < globeRadius * 1.08) return
    context.beginPath()
    context.arc(x, y, star.radius, 0, Math.PI * 2)
    context.fillStyle = `rgba(185, 218, 232, ${star.alpha})`
    context.fill()
  })
}

export function InteractiveFleetGlobe({
  assets,
  selectedId,
  tick,
  onSelect,
}: {
  assets: GlobeFleetAsset[]
  selectedId: string
  tick: number
  onSelect: (id: string) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<GlobeView>({ ...DEFAULT_VIEW })
  const frameRef = useRef<number | null>(null)
  const spinFrameRef = useRef<number | null>(null)
  const hitsRef = useRef<MarkerHit[]>([])
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const lastInteractionRef = useRef(0)
  const lastSpinDrawRef = useRef(0)
  const lastHudRefreshRef = useRef(0)
  const [hud, setHud] = useState({ ...DEFAULT_VIEW, visibleAssets: 0 })
  const [autoRotate, setAutoRotate] = useState(true)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const host = hostRef.current
    if (!canvas || !host) return
    const bounds = host.getBoundingClientRect()
    const width = Math.max(320, Math.floor(bounds.width))
    const height = Math.max(300, Math.floor(bounds.height))
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== width * ratio || canvas.height !== height * ratio) {
      canvas.width = width * ratio
      canvas.height = height * ratio
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
    }

    const context = canvas.getContext('2d', { alpha: false })
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    const view = viewRef.current
    hitsRef.current = []

    const background = context.createLinearGradient(0, 0, 0, height)
    background.addColorStop(0, '#111b23')
    background.addColorStop(1, '#071016')
    context.fillStyle = background
    context.fillRect(0, 0, width, height)

    if (view.zoom < LOCAL_LAYER_ZOOM) {
      const centerX = width / 2
      const centerY = height / 2
      const radius = Math.min(width, height) * 0.39 * view.zoom
      drawStarfield(context, width, height, centerX, centerY, radius)

      const atmosphere = context.createRadialGradient(centerX, centerY, radius * .73, centerX, centerY, radius * 1.26)
      atmosphere.addColorStop(0, 'rgba(43, 154, 177, 0)')
      atmosphere.addColorStop(.74, 'rgba(48, 178, 206, .05)')
      atmosphere.addColorStop(1, 'rgba(68, 208, 234, 0)')
      context.beginPath()
      context.arc(centerX, centerY, radius * 1.26, 0, Math.PI * 2)
      context.fillStyle = atmosphere
      context.fill()

      const globeGlow = context.createRadialGradient(centerX - radius * .32, centerY - radius * .39, radius * .04, centerX, centerY, radius)
      globeGlow.addColorStop(0, '#2f4753')
      globeGlow.addColorStop(.58, '#152931')
      globeGlow.addColorStop(1, '#071218')
      context.beginPath()
      context.arc(centerX, centerY, radius, 0, Math.PI * 2)
      context.fillStyle = globeGlow
      context.fill()

      context.save()
      context.beginPath()
      context.arc(centerX, centerY, radius, 0, Math.PI * 2)
      context.clip()

      for (let latitude = -60; latitude <= 60; latitude += 30) {
        const points: ScreenPoint[] = []
        for (let longitude = -180; longitude <= 180; longitude += 4) points.push(globalPoint(latitude, longitude, view, width, height))
        drawHorizonAwareLine(context, points, 'rgba(124, 203, 220, .14)', .8)
      }
      for (let longitude = -150; longitude <= 180; longitude += 30) {
        const points: ScreenPoint[] = []
        for (let latitude = -88; latitude <= 88; latitude += 3) points.push(globalPoint(latitude, longitude, view, width, height))
        drawHorizonAwareLine(context, points, 'rgba(124, 203, 220, .11)', .8)
      }

      LAND.forEach((shape) => {
        const projected = shape.map(([longitude, latitude]) => globalPoint(latitude, longitude, view, width, height))
        const visible = projected.filter((point) => point.visible)
        if (visible.length < 3) return
        context.beginPath()
        context.moveTo(visible[0].x, visible[0].y)
        visible.slice(1).forEach((point) => context.lineTo(point.x, point.y))
        context.closePath()
        context.fillStyle = '#26363e'
        context.strokeStyle = 'rgba(111, 140, 148, .72)'
        context.lineWidth = .85
        context.fill()
        context.stroke()
      })

      TERRAIN_SEAMS.forEach((seam) => {
        const projected = seam.map(([longitude, latitude]) => globalPoint(latitude, longitude, view, width, height))
        drawHorizonAwareLine(context, projected, 'rgba(120, 152, 160, .42)', .55)
      })

      const nightSide = context.createLinearGradient(centerX - radius * .95, centerY - radius * .78, centerX + radius * .9, centerY + radius * .72)
      nightSide.addColorStop(0, 'rgba(1, 6, 10, 0)')
      nightSide.addColorStop(.48, 'rgba(1, 6, 10, .08)')
      nightSide.addColorStop(1, 'rgba(1, 6, 10, .76)')
      context.fillStyle = nightSide
      context.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2)
      context.restore()

      context.beginPath()
      context.arc(centerX, centerY, radius, 0, Math.PI * 2)
      context.strokeStyle = 'rgba(117, 204, 222, .64)'
      context.lineWidth = 1.35
      context.stroke()
      context.beginPath()
      context.arc(centerX, centerY, radius + 4, 0, Math.PI * 2)
      context.strokeStyle = 'rgba(105, 224, 239, .12)'
      context.lineWidth = 3
      context.stroke()

      if (assets.length) {
        const regionLatitude = assets.reduce((sum, asset) => sum + asset.latitude, 0) / assets.length
        const regionLongitude = assets.reduce((sum, asset) => sum + asset.longitude, 0) / assets.length
        const region = globalPoint(regionLatitude, regionLongitude, view, width, height)
        if (region.visible) {
          const pulse = 10 + (tick % 3) * 3
          context.beginPath()
          context.arc(region.x, region.y, pulse, 0, Math.PI * 2)
          context.fillStyle = 'rgba(255, 74, 74, .12)'
          context.fill()
          context.strokeStyle = 'rgba(255, 84, 84, .7)'
          context.lineWidth = 1
          context.stroke()
          context.beginPath()
          context.arc(region.x, region.y, 4.6, 0, Math.PI * 2)
          context.fillStyle = '#ff5d5d'
          context.fill()
          context.strokeStyle = '#fff1e8'
          context.lineWidth = 1.2
          context.stroke()
          context.font = '700 10px JetBrains Mono, monospace'
          context.fillStyle = '#e6f5f7'
          context.fillText(`${assets.length} SYSTEMS · ZOOM TO REVEAL`, region.x + 14, region.y + 4)
        }
      }
    } else {
      context.strokeStyle = 'rgba(137,180,199,.1)'
      context.lineWidth = 1
      const gridSize = 42
      for (let x = width % gridSize; x < width; x += gridSize) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke() }
      for (let y = height % gridSize; y < height; y += gridSize) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke() }
      context.beginPath()
      context.arc(width / 2, height / 2, Math.min(width, height) * 0.46, 0, Math.PI * 2)
      context.strokeStyle = 'rgba(109,135,148,.35)'
      context.lineWidth = 2
      context.stroke()

      const selected = assets.find((asset) => asset.id === selectedId) ?? assets[0]
      if (selected) {
        const route = [
          [selected.latitude - .006, selected.longitude - .008],
          [selected.latitude - .003, selected.longitude - .004],
          [selected.latitude, selected.longitude],
          [selected.latitude + .004, selected.longitude + .006],
          [selected.latitude + .007, selected.longitude + .011],
        ].map(([latitude, longitude]) => localPoint(latitude, longitude, view, width, height))
        drawLine(context, route, '#0055ff', 4)
        drawLine(context, route.slice(0, 3), '#ffcc00', 4)

        const fence = [
          [selected.latitude - .012, selected.longitude - .014], [selected.latitude + .012, selected.longitude - .014],
          [selected.latitude + .012, selected.longitude + .016], [selected.latitude - .012, selected.longitude + .016],
          [selected.latitude - .012, selected.longitude - .014],
        ].map(([latitude, longitude]) => localPoint(latitude, longitude, view, width, height))
        drawLine(context, fence, '#4e8cff', 2, [8, 6])
      }

      assets.forEach((asset) => {
        const point = localPoint(asset.latitude, asset.longitude, view, width, height)
        if (point.x < -120 || point.x > width + 120 || point.y < -40 || point.y > height + 40) return
        const colour = TONE_COLOURS[asset.tone]
        const isSelected = asset.id === selectedId
        if (isSelected) {
          context.beginPath()
          context.arc(point.x, point.y, 18 + (tick % 2) * 3, 0, Math.PI * 2)
          context.strokeStyle = colour
          context.globalAlpha = .5
          context.lineWidth = 2
          context.stroke()
          context.globalAlpha = 1
        }
        context.save()
        context.translate(point.x, point.y)
        context.rotate(radians(asset.heading))
        context.beginPath()
        context.moveTo(0, -12)
        context.lineTo(8, 10)
        context.lineTo(0, 6)
        context.lineTo(-8, 10)
        context.closePath()
        context.fillStyle = colour
        context.strokeStyle = '#f7f3e8'
        context.lineWidth = isSelected ? 2 : 1
        context.fill()
        context.stroke()
        context.restore()
        context.fillStyle = 'rgba(247,243,232,.94)'
        context.fillRect(point.x + 15, point.y - 15, 112, 32)
        context.strokeStyle = colour
        context.lineWidth = isSelected ? 2 : 1
        context.strokeRect(point.x + 15, point.y - 15, 112, 32)
        context.fillStyle = '#111820'
        context.font = '700 10px JetBrains Mono, monospace'
        context.fillText(asset.callsign, point.x + 22, point.y - 2)
        context.font = '9px JetBrains Mono, monospace'
        context.fillStyle = '#4b5358'
        context.fillText(asset.state.toUpperCase(), point.x + 22, point.y + 11)
        hitsRef.current.push({ ...point, id: asset.id })
      })
    }
  }, [assets, selectedId, tick])

  const scheduleDraw = useCallback(() => {
    if (frameRef.current !== null) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null
      draw()
    })
  }, [draw])

  const syncHud = useCallback(() => {
    const view = viewRef.current
    const visibleAssets = view.zoom >= LOCAL_LAYER_ZOOM
      ? assets.filter((asset) => {
        const canvas = canvasRef.current
        if (!canvas) return false
        const point = localPoint(asset.latitude, asset.longitude, view, canvas.clientWidth, canvas.clientHeight)
        return point.x >= 0 && point.x <= canvas.clientWidth && point.y >= 0 && point.y <= canvas.clientHeight
      }).length
      : 0
    setHud({ ...view, visibleAssets })
    // Controls can be used while the browser is background-throttling animation
    // frames, so paint their result immediately. Dragging still uses the
    // coalesced animation-frame path below.
    draw()
  }, [assets, draw])

  useEffect(() => {
    // The first frame is essential UI, not an animation. Drawing synchronously
    // also avoids a blank globe when a background tab pauses requestAnimationFrame.
    draw()
    const host = hostRef.current
    if (!host) return
    const observer = new ResizeObserver(scheduleDraw)
    observer.observe(host)
    return () => {
      observer.disconnect()
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current)
    }
  }, [draw, scheduleDraw])

  useEffect(() => {
    const animate = (now: number) => {
      const view = viewRef.current
      const canSpin = autoRotate
        && assets.length > 0
        && view.zoom < LOCAL_LAYER_ZOOM
        && dragRef.current === null
        && now - lastInteractionRef.current > IDLE_SPIN_DELAY_MS

      if (canSpin) {
        const previous = lastSpinDrawRef.current || now
        const elapsedSeconds = Math.min(.1, (now - previous) / 1000)
        if (now - previous >= 40) {
          view.longitude = wrapLongitude(view.longitude + AUTO_ROTATE_DEGREES_PER_SECOND * elapsedSeconds)
          lastSpinDrawRef.current = now
          draw()
        }
        if (now - lastHudRefreshRef.current >= 420) {
          lastHudRefreshRef.current = now
          setHud({ ...view, visibleAssets: 0 })
        }
      } else {
        lastSpinDrawRef.current = 0
      }

      spinFrameRef.current = window.requestAnimationFrame(animate)
    }

    spinFrameRef.current = window.requestAnimationFrame(animate)
    return () => {
      if (spinFrameRef.current !== null) window.cancelAnimationFrame(spinFrameRef.current)
    }
  }, [assets.length, autoRotate, draw])

  const noteInteraction = () => {
    lastInteractionRef.current = performance.now()
    lastSpinDrawRef.current = 0
  }

  const setZoom = (zoom: number) => {
    noteInteraction()
    viewRef.current.zoom = clamp(zoom, .72, 4.6)
    syncHud()
  }

  const focusFleet = () => {
    if (!assets.length) return
    noteInteraction()
    viewRef.current = {
      latitude: assets.reduce((sum, asset) => sum + asset.latitude, 0) / assets.length,
      longitude: assets.reduce((sum, asset) => sum + asset.longitude, 0) / assets.length,
      zoom: 3.1,
    }
    syncHud()
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    noteInteraction()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    drag.x = event.clientX
    drag.y = event.clientY
    noteInteraction()
    if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true
    const view = viewRef.current
    if (view.zoom < LOCAL_LAYER_ZOOM) {
      view.longitude = wrapLongitude(view.longitude - dx * 0.32 / view.zoom)
      view.latitude = clamp(view.latitude + dy * 0.24 / view.zoom, -80, 80)
    } else {
      const canvas = canvasRef.current
      const scale = Math.max(1, Math.min(canvas?.clientWidth ?? 600, canvas?.clientHeight ?? 500) * 28 * (view.zoom / 3))
      view.longitude = wrapLongitude(view.longitude - dx / scale / Math.max(.25, Math.cos(radians(view.latitude))))
      view.latitude = clamp(view.latitude + dy / scale, -85, 85)
    }
    scheduleDraw()
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    dragRef.current = null
    if (drag && !drag.moved) {
      const bounds = event.currentTarget.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top
      const hit = hitsRef.current.find((marker) => Math.hypot(marker.x - x, marker.y - y) < 18)
      if (hit) onSelect(hit.id)
    }
    syncHud()
  }

  const handleWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault()
    setZoom(viewRef.current.zoom + (event.deltaY < 0 ? .28 : -.28))
  }

  return <div ref={hostRef} className="relative h-full min-h-[430px] overflow-hidden bg-[#071016]">
    <canvas
      ref={canvasRef}
      className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
      aria-label="Interactive fleet globe. Drag to rotate or pan and scroll to zoom. Fleet assets appear in the local layer."
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => { dragRef.current = null }}
      onWheel={handleWheel}
    />
    <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1">
      <span className="border border-[#6bc9d9]/70 bg-[#071016]/95 px-2 py-1 font-mono text-[8px] font-bold uppercase tracking-wider text-[#9fe6ef]"><Globe2 size={9} className="mr-1 inline" />{hud.zoom >= LOCAL_LAYER_ZOOM ? 'Local fleet layer' : 'Tactical globe'}</span>
      <span className="border border-white/40 bg-[#111b23]/95 px-2 py-1 font-mono text-[8px] text-white">{hud.latitude.toFixed(2)}° · {hud.longitude.toFixed(2)}° · {hud.zoom.toFixed(1)}×</span>
      {hud.zoom >= LOCAL_LAYER_ZOOM && <span className="border border-[#39a35a] bg-[#111b23]/95 px-2 py-1 font-mono text-[8px] text-[#74d491]">{hud.visibleAssets} assets in view</span>}
    </div>
    <div className="absolute right-3 top-3 flex flex-col border border-white/50 bg-[#111b23]/95 text-white">
      <button onClick={() => setZoom(viewRef.current.zoom + .35)} className="grid h-8 w-8 place-items-center border-b border-white/30 hover:bg-white/10" title="Zoom in"><Plus size={13} /></button>
      <button onClick={() => setZoom(viewRef.current.zoom - .35)} className="grid h-8 w-8 place-items-center border-b border-white/30 hover:bg-white/10" title="Zoom out"><Minus size={13} /></button>
      <button onClick={() => { noteInteraction(); viewRef.current = { ...DEFAULT_VIEW }; syncHud() }} className="grid h-8 w-8 place-items-center border-b border-white/30 hover:bg-white/10" title="Reset globe"><RotateCcw size={12} /></button>
      <button onClick={() => { noteInteraction(); setAutoRotate((current) => !current) }} aria-pressed={autoRotate} className={`h-8 px-1 font-mono text-[7px] font-bold uppercase hover:bg-white/10 ${autoRotate ? 'text-[#9fe6ef]' : 'text-white/55'}`} title={autoRotate ? 'Pause idle rotation' : 'Resume idle rotation'}>{autoRotate ? 'Spin' : 'Still'}</button>
    </div>
    <button onClick={focusFleet} className="absolute bottom-3 right-3 flex items-center gap-2 border-2 border-ink bg-accent-yellow px-3 py-2 font-mono text-[8px] font-bold uppercase shadow-hard-sm hover:bg-accent-yellow-dim"><Crosshair size={12} />Focus fleet</button>
    <div className="pointer-events-none absolute bottom-3 left-3 max-w-xs border border-white/40 bg-[#071016]/95 px-3 py-2 font-mono text-[8px] leading-4 text-white/75">Tactical orthographic view · Drag to rotate · Scroll to zoom · Fleet details render only in the local layer</div>
  </div>
}
