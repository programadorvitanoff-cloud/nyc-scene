// npm i three @react-three/fiber @react-three/drei @react-three/postprocessing postprocessing n8ao
import React, { useRef, useMemo, useLayoutEffect, useState, useEffect } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Sky, OrbitControls } from '@react-three/drei'
import { EffectComposer, N8AO, Bloom, SMAA, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

/* ───────── utilidades ───────── */
const rng = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
const BOX = new THREE.BoxGeometry(1, 1, 1)
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10)
const CONE = new THREE.ConeGeometry(1, 1, 10)
const ICO = new THREE.IcosahedronGeometry(1, 1)

function canvasTex(size, paint, srgb) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  paint(c.getContext('2d'), size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Un InstancedMesh = un draw call. items: [{p, r, s, c}]
function Inst({ items, geo = BOX, mat, shadow = true }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const d = new THREE.Object3D(), col = new THREE.Color()
    items.forEach((it, i) => {
      d.position.set(...it.p); d.rotation.set(...(it.r || [0, 0, 0])); d.scale.set(...(it.s || [1, 1, 1]))
      d.updateMatrix(); ref.current.setMatrixAt(i, d.matrix)
      if (it.c) ref.current.setColorAt(i, col.set(it.c))
    })
    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
  }, [items])
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} castShadow={shadow} receiveShadow frustumCulled={false} />
}

/* ───────── texturas procedurales de fachada ───────── */
const KINDS = {
  brick: { wall: '#8c4b39', wr: '#d4d4d4', win: '#26303c', sill: '#c9bfae' },
  stone: { wall: '#cdc3ac', wr: '#b4b4b4', win: '#2b3441', sill: '#e6dfd0' },
  glass: { wall: '#1b2128', wr: '#303030', win: '#6f93b3', sill: '#1b2128' },
}
function paintFacade(kind, layer, g, S) {
  const K = KINDS[kind], N = 8, C = S / N, rr = rng(97 + kind.length)
  const pick = (a, r, e) => (layer === 'a' ? a : layer === 'r' ? r : e)
  g.fillStyle = pick(K.wall, K.wr, '#000'); g.fillRect(0, 0, S, S)
  if (kind === 'brick' && layer === 'a')
    for (let y = 0; y < S; y += 8)
      for (let x = -((y / 8) % 2) * 16; x < S; x += 32) {
        g.fillStyle = `hsl(${8 + rr() * 8},${40 + rr() * 15}%,${27 + rr() * 12}%)`
        g.fillRect(x + 1, y + 1, 30, 6)
      }
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const x = c * C, y = r * C, lit = (r * 7 + c * 13 + kind.length) % 5 === 0
      if (kind === 'glass') {
        g.fillStyle = pick(`hsl(205,${25 + rr() * 15}%,${35 + rr() * 20}%)`, '#1c1c1c', lit ? '#6a5a3a' : '#000')
        g.fillRect(x + 2, y + 2, C - 4, C - 4)
      } else {
        g.fillStyle = pick(K.win, '#262626', lit ? '#8a6c3c' : '#000'); g.fillRect(x + 10, y + 10, C - 20, C - 24)
        g.fillStyle = pick(K.sill, K.wr, '#000'); g.fillRect(x + 7, y + C - 14, C - 14, 5)
      }
    }
}
const noise = (base, amp) => (g, S) => {
  const im = g.createImageData(S, S)
  for (let i = 0; i < im.data.length; i += 4) { const v = base + Math.random() * amp; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255 }
  g.putImageData(im, 0, 0)
}

let ASSETS
function assets() {
  if (ASSETS) return ASSETS
  const tiles = {}
  for (const k in KINDS)
    tiles[k] = ['a', 'r', 'e'].map((l) => canvasTex(512, (g, S) => paintFacade(k, l, g, S), l !== 'r'))
  const rough = canvasTex(256, noise(150, 90)); rough.repeat.set(4, 4)
  const facadeMat = (kind, h) => {
    const [a, r, e] = tiles[kind].map((t) => { const c = t.clone(); c.repeat.set(38 / 32, h / 28); c.needsUpdate = true; return c })
    return new THREE.MeshStandardMaterial({ map: a, roughnessMap: r, emissiveMap: e, emissive: '#ffffff', emissiveIntensity: 0.5, metalness: kind === 'glass' ? 0.4 : 0 })
  }
  ASSETS = {
    facadeMat,
    roof: new THREE.MeshStandardMaterial({ color: '#3a3b3e', roughness: 0.9 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#b9b8b3', roughness: 1, roughnessMap: rough, bumpMap: rough, bumpScale: 1.2 }),
    asphalt: new THREE.MeshStandardMaterial({ color: '#2b2d31', roughness: 0.9, roughnessMap: rough, bumpMap: rough }),
    frame: new THREE.MeshStandardMaterial({ color: '#1a1d24', metalness: 0.85, roughness: 0.25 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#d8ecff', transmission: 0.65, roughness: 0.08, metalness: 0.1, ior: 1.52, reflectivity: 0.95, envMapIntensity: 2.2, thickness: 0.3 }),
    partition: new THREE.MeshStandardMaterial({ color: '#cfe6f5', transparent: true, opacity: 0.22, roughness: 0.05 }),
    strip: new THREE.MeshStandardMaterial({ color: '#ffdfa8', emissive: '#ffdfa8', emissiveIntensity: 1.4 }),
    screen: new THREE.MeshStandardMaterial({ color: '#10161d', emissive: '#9fd0ff', emissiveIntensity: 1.2 }),
    desk: new THREE.MeshStandardMaterial({ color: '#c8b595', roughness: 0.6 }),
    chair: new THREE.MeshStandardMaterial({ color: '#23262b', roughness: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ color: '#8d9299', metalness: 0.7, roughness: 0.4 }),
    wood: new THREE.MeshStandardMaterial({ color: '#6b4a2f', roughness: 0.9 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 }),
    white: new THREE.MeshStandardMaterial({ color: '#ececec', roughness: 0.6 }),
    taxi: new THREE.MeshPhysicalMaterial({ color: '#f5b700', roughness: 0.3, metalness: 0.5, clearcoat: 1 }),
    cabin: new THREE.MeshStandardMaterial({ color: '#1b2430', roughness: 0.1, metalness: 0.6 }),
    lamp: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
  }
  return ASSETS
}

/* ───────── edificio en V (plano vertical X-Y) ─────────
   Dos brazos que parten juntos en la base y se abren hacia arriba. Pisos horizontales desplazados en X.
   Cada piso: pasillo central, 3 mini oficinas por lado (tabiques + vidrio) y una zona común al frente. */
const TH = (14 * Math.PI) / 180, T = Math.tan(TH)
const W = 11, D = 24, F = 24, FH = 4, H = F * FH, BRIDGES = [6, 12, 18]
const armX = (s, y) => s * (W / 2 + y * T)
const COLS = ['#c0392b', '#2e86c1', '#27ae60', '#f1c40f', '#8e44ad', '#e67e22']
const GREENS = ['#2f7d3a', '#3c9a4a', '#256b33']

function buildV() {
  const o = { slab: [], frame: [], strip: [], wall: [], pane: [], desk: [], seat: [], back: [], stand: [], lbase: [], lshade: [],
    shelf: [], book: [], cab: [], pot: [], leaf: [], sofa: [], mon: [[], [], []] }
  const r = rng(11)
  const P = (k, x, y, z, sx, sy, sz, c) => o[k].push({ p: [x, y, z], s: [sx, sy, sz], c })
  const tilt = (s, dx, z) => ({ p: [armX(s, H / 2) + dx, H / 2, z], r: [0, 0, -s * TH], s: [0.14, H / Math.cos(TH), 0.14] })
  for (const s of [-1, 1]) {
    for (let f = 0; f <= F; f++) {
      const y = f * FH, cx = armX(s, y), b = y + 0.2
      P('slab', cx, y, 0, W - 0.3, 0.4, D - 0.3)
      for (const z of [-D / 2, D / 2]) P('frame', cx, y, z, W + 0.2, 0.3, 0.2)
      if (f === F) continue
      P('strip', cx, y + FH - 0.25, 0, 0.3, 0.05, D - 2)               // pasillo
      for (const z of [-6, 0, 6]) for (const q of [-1, 1]) P('wall', cx + q * 3.4, b + 1.4, z, 4, 2.8, 0.1) // tabiques entre oficinas
      for (const q of [-1, 1]) {
        const ox = cx + q * 3.4
        for (let k = 0; k < 4; k++) {
          const mz = -9 + k * 6
          P('pane', cx + q * 1.3, b + 1.35, mz - 0.9, 0.05, 2.7, 3.6)   // vidrio hacia pasillo
          P('pane', cx + q * 1.3, b + 1.35, mz + 2.55, 0.05, 2.7, 0.9)  // (hueco de puerta entre ambos)
          P('strip', ox, y + FH - 0.25, mz, 0.35, 0.05, 3.6)
          const pot = (x, z, h) => { P('pot', x, b + 0.2, z, 0.2, 0.4, 0.2); P('leaf', x, b + 0.4 + h / 2, z, 0.4, h, 0.4, GREENS[Math.floor(r() * 3)]) }
          if (k < 3) {
            P('desk', ox, b + 0.75, mz - 0.6, 1.6, 0.05, 0.8); P('desk', ox - 0.75, b + 0.38, mz - 0.6, 0.05, 0.75, 0.7); P('desk', ox + 0.75, b + 0.38, mz - 0.6, 0.05, 0.75, 0.7)
            P('seat', ox, b + 0.45, mz + 0.3, 0.5, 0.08, 0.5); P('stand', ox, b + 0.22, mz + 0.3, 0.06, 0.4, 0.06); P('back', ox, b + 0.75, mz + 0.55, 0.5, 0.5, 0.07)
            o.mon[(f + k + (q > 0 ? 1 : 0)) % 3].push({ p: [ox, b + 1.05, mz - 0.7], s: [0.7, 0.4, 0.04] }); P('stand', ox, b + 0.9, mz - 0.7, 0.05, 0.2, 0.05)
            P('lbase', ox + 0.65, b + 0.8, mz - 0.8, 0.1, 0.05, 0.1); P('lshade', ox + 0.65, b + 1.02, mz - 0.75, 0.14, 0.1, 0.14)
            P('cab', cx + q * 1.9, b + 0.65, mz + 2.4, 0.5, 1.3, 0.8); pot(ox + q * 1.6, mz + 2.5, 0.7)
            if (k > 0) { P('shelf', ox, b + 1, mz - 2.78, 1.8, 2, 0.3); for (let i = 0; i < 3; i++) P('book', ox, b + 0.5 + i * 0.6, mz - 2.62, 1.6, 0.3, 0.04, COLS[(f + k + i) % 6]) }
            else pot(ox, mz - 2.5, 1.1)
          } else { // zona común
            P('sofa', ox, b + 0.3, mz + 1.8, 2.4, 0.6, 0.9); P('sofa', ox, b + 0.7, mz + 2.2, 2.4, 0.5, 0.2)
            P('desk', ox, b + 0.35, mz, 1, 0.05, 1); pot(ox - 1.5, mz - 2, 1); pot(ox + 1.5, mz - 2, 1.3); pot(ox + 1.7, mz + 2.2, 0.9)
          }
        }
      }
    }
    for (let dx = -W / 2; dx <= W / 2 + 0.01; dx += 2.2) for (const z of [-D / 2, D / 2]) o.frame.push(tilt(s, dx, z))
    for (let z = -D / 2; z <= D / 2 + 0.01; z += 3) for (const dx of [-W / 2, W / 2]) o.frame.push(tilt(s, dx, z))
  }
  const bridges = BRIDGES.map((fb) => {
    const y = fb * FH, half = y * T + 0.4
    P('slab', 0, y, 0, 2 * half, 0.4, D - 4)
    P('strip', 0, y + FH - 0.25, 0, 2 * half, 0.05, 0.35)
    for (const z of [-(D - 4) / 2, (D - 4) / 2]) { P('frame', 0, y, z, 2 * half, 0.3, 0.2); P('frame', 0, y + FH, z, 2 * half, 0.3, 0.2) }
    return { y, w: 2 * half }
  })
  return { o, bridges }
}

function uiTex(v) {
  return canvasTex(256, (g, S) => {
    g.fillStyle = '#0d1117'; g.fillRect(0, 0, S, S); g.fillStyle = '#1f6feb'; g.fillRect(0, 0, S, 18)
    if (v === 0) for (let i = 0; i < 8; i++) { const h = 30 + ((i * 53) % 120); g.fillStyle = `hsl(${200 + i * 18},70%,55%)`; g.fillRect(20 + i * 28, S - 20 - h, 18, h) }
    else if (v === 1) for (let i = 0; i < 14; i++) { g.fillStyle = ['#7ee787', '#79c0ff', '#ffa657', '#d2a8ff'][i % 4]; g.fillRect(16 + (i % 3) * 14, 34 + i * 15, 40 + ((i * 37) % 140), 7) }
    else { g.strokeStyle = '#3fb950'; g.lineWidth = 3; g.beginPath(); for (let i = 0; i <= 10; i++) { const y = S - 60 - Math.sin(i * 0.9) * 40 - i * 8; i ? g.lineTo(20 + i * 21, y) : g.moveTo(20, y) } g.stroke(); g.fillStyle = '#f0883e'; g.fillRect(30, 30, 60, 24) }
  }, true)
}
let EXTRA
const extra = () => EXTRA ||= {
  wall: new THREE.MeshStandardMaterial({ color: '#f1eee8', roughness: 0.85 }),
  pot: new THREE.MeshStandardMaterial({ color: '#8a5a44', roughness: 0.8 }),
  sofa: new THREE.MeshStandardMaterial({ color: '#5f7088', roughness: 0.9 }),
  screens: [0, 1, 2].map((v) => new THREE.MeshStandardMaterial({ color: '#0a0d12', emissive: '#ffffff', emissiveMap: uiTex(v), emissiveIntensity: 1.2 })),
}

function VBuilding({ M }) {
  const { o, bridges } = useMemo(buildV, [])
  const X = extra()
  const arms = useMemo(() => [-1, 1].map((s) => {
    const g = new THREE.BoxGeometry(W, H, D); g.translate(0, H / 2, 0)
    g.applyMatrix4(new THREE.Matrix4().set(1, s * T, 0, s * W / 2, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1))
    return g
  }), [])
  return (
    <>
      {arms.map((g, i) => <mesh key={i} geometry={g} material={M.glass} />)}
      {bridges.map((b, i) => <mesh key={i} geometry={BOX} material={M.glass} position={[0, b.y + FH / 2 - 0.05, 0]} scale={[b.w - 0.2, FH - 0.5, D - 4]} />)}
      <Inst items={o.slab} mat={M.concrete} />
      <Inst items={o.frame} mat={M.frame} />
      <Inst items={o.wall} mat={X.wall} />
      <Inst items={o.pane} mat={M.partition} shadow={false} />
      <Inst items={o.strip} mat={M.strip} shadow={false} />
      <Inst items={o.desk} mat={M.desk} />
      <Inst items={[...o.seat, ...o.back, ...o.stand]} mat={M.chair} shadow={false} />
      {o.mon.map((m, i) => <Inst key={i} items={m} mat={X.screens[i]} shadow={false} />)}
      <Inst items={o.lbase} mat={M.metal} shadow={false} />
      <Inst items={o.lshade} mat={M.strip} shadow={false} />
      <Inst items={o.shelf} mat={M.wood} />
      <Inst items={o.book} mat={M.leaf} shadow={false} />
      <Inst items={o.cab} mat={M.metal} />
      <Inst items={o.pot} geo={CYL} mat={X.pot} shadow={false} />
      <Inst items={o.leaf} geo={ICO} mat={M.leaf} shadow={false} />
      <Inst items={o.sofa} mat={X.sofa} shadow={false} />
    </>
  )
}

/* ───────── ciudad ───────── */
const CENTERS = [-4, -3, -2, -1, 0, 1, 2, 3].map((i) => i * 60 + 30)
const HEIGHTS = [28, 56, 98, 140]

function buildCity() {
  const r = rng(42), groups = {}
  const roof = { ac: [], tank: [], cone: [], leg: [], rail: [], ant: [] }
  const walk = [], tree = [], foli = [], pole = [], tl = [], tlLamp = [], zebra = []
  for (let i = -4; i <= 3; i++)
    for (let j = -4; j <= 3; j++) {
      const cz = j * 60
      walk.push({ p: [i * 60, 0.1, cz], s: [44, 0.2, 44] })
      for (let k = -2; k <= 2; k++) for (const e of [-1, 1]) {
        for (const [x, z] of [[k * 9, e * 20], [e * 20, k * 9]]) {
          const px = i * 60 + x, pz = cz + z
          tree.push({ p: [px, 1.4, pz], s: [0.25, 2.5, 0.25] })
          foli.push({ p: [px, 4.2, pz], s: [2, 2.2, 2], c: new THREE.Color().setHSL(0.25 + r() * 0.08, 0.45, 0.25 + r() * 0.1) })
        }
      }
      if (i === 0 && j >= 0 && j <= 2) continue // plaza y bulevar frente a la V
      const kind = ['brick', 'stone', 'glass'][Math.floor(r() * 3)]
      const dist = Math.hypot(i, j), h = HEIGHTS[Math.min(3, Math.floor(r() * 2 + dist * 0.55))]
      const key = kind + h
      ;(groups[key] ||= { kind, h, items: [] }).items.push({ p: [i * 60, h / 2 + 0.2, cz] })
      const top = h + 0.2
      for (let n = 0; n < 4; n++) roof.ac.push({ p: [i * 60 + (r() - 0.5) * 26, top + 0.8, cz + (r() - 0.5) * 26], s: [2.2, 1.6, 1.6], r: [0, r() * 3, 0] })
      if (kind !== 'glass') {
        const tx = i * 60 + (r() - 0.5) * 20, tz = cz + (r() - 0.5) * 20
        roof.tank.push({ p: [tx, top + 5, tz], s: [1.8, 3, 1.8] }); roof.cone.push({ p: [tx, top + 7.2, tz], s: [2, 1.4, 2] })
        roof.leg.push({ p: [tx, top + 1.8, tz], s: [0.3, 3.6, 0.3] })
      }
      for (const [x, z, sx, sz] of [[0, 18, 36, .1], [0, -18, 36, .1], [18, 0, .1, 36], [-18, 0, .1, 36]])
        roof.rail.push({ p: [i * 60 + x, top + 0.5, cz + z], s: [sx, 1, sz] })
      roof.ant.push({ p: [i * 60 + 10, top + 5, cz - 10], s: [0.12, 10, 0.12] })
    }
  for (const ix of CENTERS) for (const iz of CENTERS) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let k = -3; k <= 3; k++) zebra.push(dx
        ? { p: [ix + dx * 10.5, 0.03, iz + k * 1.6], s: [3.2, 0.03, 0.7] }
        : { p: [ix + k * 1.6, 0.03, iz + dz * 10.5], s: [0.7, 0.03, 3.2] })
    }
    for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      pole.push({ p: [ix + sx * 7.5, 4.5, iz + sz * 7.5], s: [0.1, 9, 0.1] })
      if (sx === sz) {
        tl.push({ p: [ix + sx * 7.5, 5.2, iz + sz * 7.5], s: [0.4, 1.2, 0.4] })
        tlLamp.push({ p: [ix + sx * 7.5, 5.6, iz + sz * 7.5 + 0.22], s: [0.2, 0.2, 0.05], c: '#ff3b30' }, { p: [ix + sx * 7.5, 4.8, iz + sz * 7.5 + 0.22], s: [0.2, 0.2, 0.05], c: '#34c759' })
      }
    }
  }
  return { groups: Object.values(groups), roof, walk, tree, foli, pole, tl, tlLamp, zebra }
}

function City({ M }) {
  const c = useMemo(buildCity, [])
  const mats = useMemo(() => c.groups.map((g) => [M.facadeMat(g.kind, g.h), M.facadeMat(g.kind, g.h), M.roof, M.roof, M.facadeMat(g.kind, g.h), M.facadeMat(g.kind, g.h)]), [c, M])
  const geos = useMemo(() => c.groups.map((g) => new THREE.BoxGeometry(38, g.h, 38)), [c])
  return (
    <>
      {c.groups.map((g, i) => <Inst key={i} items={g.items} mat={mats[i]} geo={geos[i]} />)}
      <Inst items={c.walk} mat={M.concrete} />
      <Inst items={c.zebra} mat={M.white} shadow={false} />
      <Inst items={c.roof.ac} mat={M.metal} />
      <Inst items={c.roof.tank} geo={CYL} mat={M.wood} />
      <Inst items={c.roof.cone} geo={CONE} mat={M.wood} />
      <Inst items={c.roof.leg} mat={M.wood} />
      <Inst items={c.roof.rail} mat={M.frame} />
      <Inst items={c.roof.ant} geo={CYL} mat={M.metal} />
      <Inst items={c.tree} geo={CYL} mat={M.wood} />
      <Inst items={c.foli} geo={ICO} mat={M.leaf} />
      <Inst items={c.pole} geo={CYL} mat={M.frame} />
      <Inst items={c.tl} mat={M.frame} />
      <Inst items={c.tlLamp} mat={M.lamp} shadow={false} />
    </>
  )
}

/* ───────── taxis en movimiento (2 instancedMesh, matrices por frame) ───────── */
function Taxis({ M, n = 48 }) {
  const body = useRef(), cab = useRef()
  const cars = useMemo(() => {
    const r = rng(5)
    return Array.from({ length: n }, () => {
      const dir = r() > 0.5 ? 1 : -1
      return { alongX: r() > 0.5, c: CENTERS[Math.floor(r() * 8)], dir, lane: dir * 3.5, v: 8 + r() * 5, o: r() * 480 }
    })
  }, [n])
  const d = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    cars.forEach((k, i) => {
      const u = ((((k.o + k.dir * k.v * t) % 480) + 480) % 480) - 240
      const [x, z] = k.alongX ? [u, k.c + k.lane] : [k.c - k.lane, u]
      d.rotation.set(0, k.alongX ? 0 : Math.PI / 2, 0)
      d.position.set(x, 0.75, z); d.scale.set(4.4, 1.1, 1.9); d.updateMatrix(); body.current.setMatrixAt(i, d.matrix)
      d.position.set(x, 1.6, z); d.scale.set(2.2, 0.7, 1.7); d.updateMatrix(); cab.current.setMatrixAt(i, d.matrix)
    })
    body.current.instanceMatrix.needsUpdate = cab.current.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <instancedMesh ref={body} args={[BOX, M.taxi, n]} castShadow frustumCulled={false} />
      <instancedMesh ref={cab} args={[BOX, M.cabin, n]} castShadow frustumCulled={false} />
    </>
  )
}

/* ───────── escena ───────── */
const EL = (35 * Math.PI) / 180, AZ = (235 * Math.PI) / 180
const SUN = [Math.cos(EL) * Math.sin(AZ), Math.sin(EL), Math.cos(EL) * Math.cos(AZ)]
const OUT_POS = new THREE.Vector3(0, 22, 150), OUT_TGT = new THREE.Vector3(0, 48, 0)
const eye = (arm, floor) => new THREE.Vector3(armX(arm, floor * FH), floor * FH + 1.8, 8)
const GROUND = new THREE.PlaneGeometry(1400, 1400)

function BindEnv({ mats }) {
  const { scene } = useThree()
  useFrame(() => {
    if (scene.environment) mats.forEach((m) => { if (m.envMap !== scene.environment) { m.envMap = scene.environment; m.needsUpdate = true } })
  })
  return null
}

// Transición suave (posición + target), caminar con WASD/flechas y límites del brazo
function Rig({ ui, controls }) {
  const { camera } = useThree()
  const goal = useRef({ p: OUT_POS.clone(), t: OUT_TGT.clone(), go: false })
  const keys = useRef({}), light = useRef()
  useLayoutEffect(() => {
    const dn = (e) => (keys.current[e.code] = true), up = (e) => (keys.current[e.code] = false)
    addEventListener('keydown', dn); addEventListener('keyup', up)
    return () => { removeEventListener('keydown', dn); removeEventListener('keyup', up) }
  }, [])
  useLayoutEffect(() => {
    const g = goal.current
    if (ui.mode === 'outside') { g.p.copy(OUT_POS); g.t.copy(OUT_TGT) }
    else { g.p.copy(eye(ui.arm, ui.floor)); g.t.copy(g.p).add(new THREE.Vector3(0, 0, -0.1)) }
    g.go = true
  }, [ui])
  useFrame((_, dt) => {
    const c = controls.current, g = goal.current
    if (!c) return
    const inside = ui.mode === 'inside'
    if (g.go) {
      const k = 1 - Math.exp(-3 * dt)
      camera.position.lerp(g.p, k); c.target.lerp(g.t, k)
      if (camera.position.distanceTo(g.p) < 0.05 && c.target.distanceTo(g.t) < 0.05) { camera.position.copy(g.p); c.target.copy(g.t); g.go = false }
      Object.assign(c, { minDistance: 0.05, maxDistance: 600, minPolarAngle: 0, maxPolarAngle: Math.PI, enableZoom: false, enablePan: false })
    } else {
      Object.assign(c, inside
        ? { minDistance: 0.05, maxDistance: 600, minPolarAngle: Math.PI * 0.08, maxPolarAngle: Math.PI * 0.92, enableZoom: false, enablePan: false, rotateSpeed: -0.4 }
        : { minDistance: 15, maxDistance: 160, minPolarAngle: 0, maxPolarAngle: Math.PI * 0.58, enableZoom: true, enablePan: true, rotateSpeed: 1 })
      if (inside) {
        const K = keys.current, f = new THREE.Vector3().subVectors(c.target, camera.position).setY(0).normalize()
        const mv = (K.KeyW || K.ArrowUp ? 1 : 0) - (K.KeyS || K.ArrowDown ? 1 : 0), st = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0)
        if (mv || st) {
          const np = camera.position.clone().addScaledVector(f, mv * 4 * dt).addScaledVector(new THREE.Vector3(-f.z, 0, f.x), st * 4 * dt)
          const cx = armX(ui.arm, ui.floor * FH)
          np.x = THREE.MathUtils.clamp(np.x, cx - 4.8, cx + 4.8); np.z = THREE.MathUtils.clamp(np.z, -11.2, 11.2)
          const d = np.sub(camera.position); camera.position.add(d); c.target.add(d)
        }
      }
    }
    c.update()
    if (light.current) {
      light.current.position.copy(camera.position).y -= 0.3
      light.current.intensity = THREE.MathUtils.lerp(light.current.intensity, inside ? 25 : 0, 0.05)
    }
  })
  return <pointLight ref={light} color="#ffe2b8" intensity={0} distance={22} decay={1.5} />
}

function Scene({ ui }) {
  const M = assets(), controls = useRef()
  return (
    <>
      <fogExp2 attach="fog" args={['#dce8f5', 0.0018]} />
      <Sky sunPosition={SUN.map((v) => v * 400)} turbidity={4} rayleigh={1.2} />
      <Environment preset="city" environmentIntensity={0.6} />
      <BindEnv mats={[M.glass]} />
      <hemisphereLight args={['#b9d5ff', '#3d352e', 0.8]} />
      <directionalLight
        color="#fff5e4" intensity={3.5} position={SUN.map((v) => v * 180)} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0005}
        shadow-camera-left={-170} shadow-camera-right={170} shadow-camera-top={170} shadow-camera-bottom={-170}
        shadow-camera-near={10} shadow-camera-far={450}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow geometry={GROUND} material={M.asphalt} />
      <VBuilding M={M} />
      <City M={M} />
      <Taxis M={M} />
      <OrbitControls ref={controls} makeDefault target={OUT_TGT} />
      <Rig ui={ui} controls={controls} />
      <EffectComposer multisampling={0} disableNormalPass>
        <N8AO aoRadius={2.5} distanceFalloff={1} intensity={3} quality="medium" halfRes />
        <Bloom luminanceThreshold={1.1} intensity={0.3} mipmapBlur />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
      </EffectComposer>
    </>
  )
}

const CSS = `
.hud{position:absolute;inset:0;pointer-events:none;font-family:'Avenir Next','Segoe UI',system-ui,sans-serif;color:#1a1d24}
.hud button{pointer-events:auto;cursor:pointer;font:inherit;border:0}
.start{position:absolute;left:50%;bottom:9vh;transform:translateX(-50%);padding:18px 54px;border-radius:999px;font-size:22px;font-weight:600;letter-spacing:.08em;
  background:linear-gradient(135deg,#ffdfa8,#f4b860);color:#1a1d24;box-shadow:0 10px 40px rgba(244,184,96,.55),inset 0 1px 0 #fff8;transition:transform .2s,box-shadow .2s}
.start:hover{transform:translateX(-50%) scale(1.06);box-shadow:0 14px 50px rgba(244,184,96,.8)}
.panel{position:absolute;top:20px;left:20px;display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:16px;background:rgba(255,255,255,.72);backdrop-filter:blur(12px);box-shadow:0 8px 30px #0003}
.panel b{font-size:18px}.row{display:flex;gap:8px;align-items:center}
.panel button{padding:8px 14px;border-radius:10px;background:#1a1d24;color:#ffdfa8;font-weight:600}
.panel button:hover{background:#343a48}.panel .exit{background:#ffdfa8;color:#1a1d24}
.hint{position:absolute;bottom:20px;left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:999px;background:#1a1d24b0;color:#fff;font-size:13px}
`

export default function NYCScene() {
  const [ui, setUi] = useState({ mode: 'outside', floor: 10, arm: -1 })
  const go = (p) => setUi((u) => ({ ...u, ...p }))
  useEffect(() => {
    const h = (e) => {
      if (ui.mode !== 'inside') return
      if (e.code === 'KeyE') go({ floor: Math.min(F - 1, ui.floor + 1) })
      if (e.code === 'KeyQ') go({ floor: Math.max(0, ui.floor - 1) })
      if (e.code === 'Escape') go({ mode: 'outside' })
    }
    addEventListener('keydown', h); return () => removeEventListener('keydown', h)
  }, [ui])
  const inside = ui.mode === 'inside'
  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <style>{CSS}</style>
      <Canvas
        shadows="soft" dpr={[1, 1.5]} camera={{ position: OUT_POS.toArray(), fov: 40, near: 0.15, far: 1500 }}
        gl={{ antialias: false, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.1 }}
      >
        <Scene ui={ui} />
      </Canvas>
      <div className="hud">
        {!inside && <button className="start" onClick={() => go({ mode: 'inside' })}>Start</button>}
        {inside && (
          <>
            <div className="panel">
              <b>Piso {ui.floor + 1} · Brazo {ui.arm < 0 ? 'izquierdo' : 'derecho'}</b>
              <div className="row"><button onClick={() => go({ floor: Math.min(F - 1, ui.floor + 1) })}>▲ Subir</button><button onClick={() => go({ floor: Math.max(0, ui.floor - 1) })}>▼ Bajar</button></div>
              <div className="row"><button onClick={() => go({ arm: -1 })}>◀ Izquierdo</button><button onClick={() => go({ arm: 1 })}>Derecho ▶</button></div>
              <button className="exit" onClick={() => go({ mode: 'outside' })}>Volver al exterior</button>
            </div>
            <div className="hint">Arrastra para mirar · WASD / flechas para caminar · Q / E cambian de piso · Esc sale</div>
          </>
        )}
      </div>
    </div>
  )
}
