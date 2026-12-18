import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import { sceneBus, type SceneState } from './sceneBus'

/**
 * Original procedural "neural presence": a translucent displaced shell, an inner
 * lattice layer, a luminous core and restrained orbital particles. Every animated
 * value is driven from sceneBus inside useFrame (no React updates per frame).
 */

const TARGETS: Record<SceneState, { amp: number; spin: number; glow: number; breathe: number }> = {
  idle: { amp: 0.045, spin: 0.06, glow: 0.85, breathe: 0.55 },
  asking: { amp: 0.06, spin: 0.08, glow: 1.0, breathe: 0.9 },
  listening: { amp: 0.04, spin: 0.05, glow: 0.95, breathe: 0.6 },
  thinking: { amp: 0.03, spin: 0.4, glow: 0.9, breathe: 0.4 },
  feedback: { amp: 0.02, spin: 0.03, glow: 1.3, breathe: 0.25 },
  paused: { amp: 0.0, spin: 0.0, glow: 0.55, breathe: 0.0 },
}

const shellVertex = /* glsl */ `
  uniform float uTime; uniform float uAmp; uniform float uPhase;
  varying vec3 vNormal; varying vec3 vView;
  float n3(vec3 p){ return sin(p.x*2.1+uTime*.7+uPhase)*sin(p.y*2.7+uTime*.55)*sin(p.z*2.3+uTime*.62+uPhase); }
  void main(){
    float d = n3(position*1.6) + .5*n3(position*3.1+1.7);
    vec3 pos = position + normal * d * uAmp;
    vec4 mv = modelViewMatrix * vec4(pos,1.);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`
const shellFragment = /* glsl */ `
  uniform vec3 uA; uniform vec3 uB; uniform float uGlow; uniform float uAlpha;
  varying vec3 vNormal; varying vec3 vView;
  void main(){
    float f = pow(1. - max(dot(vNormal, vView), 0.), 2.4);
    vec3 col = mix(uA, uB, f) * (0.35 + f*1.4) * uGlow;
    gl_FragColor = vec4(col, (uAlpha + f*.65));
  }`
const glowFragment = /* glsl */ `
  uniform vec3 uColor; uniform float uGlow; varying vec2 vUv;
  void main(){ float d = length(vUv-.5)*2.; float a = smoothstep(1.,0.,d); gl_FragColor = vec4(uColor*uGlow, a*a*.55*uGlow); }`
const glowVertex = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`

function makeShell(a: string, b: string, alpha: number, phase: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAmp: { value: 0.04 }, uPhase: { value: phase }, uA: { value: new THREE.Color(a) },
      uB: { value: new THREE.Color(b) }, uGlow: { value: 1 }, uAlpha: { value: alpha } },
    vertexShader: shellVertex, fragmentShader: shellFragment, transparent: true, depthWrite: false,
  })
}

function Presence({ low, reduced, onReady }: { low: boolean; reduced: boolean; onReady?: () => void }) {
  const group = useRef<THREE.Group>(null)
  const rings = useRef<THREE.Group>(null)
  const core = useRef<THREE.Mesh>(null)
  const glowRef = useRef<THREE.Mesh>(null)
  const { invalidate } = useThree()
  const cur = useRef({ amp: 0.04, spin: 0.06, glow: 1, breathe: 0.5 })
  const fpsAcc = useRef({ t: 0, frames: 0 })
  const drawn = useRef(0)

  const outer = useMemo(() => new THREE.IcosahedronGeometry(1, low ? 24 : 64), [low])
  const inner = useMemo(() => new THREE.IcosahedronGeometry(0.74, low ? 3 : 5), [low])
  const outerMat = useMemo(() => makeShell('#2bb5a6', '#a197ff', 0.06, 0), [])
  const innerMat = useMemo(() => {
    const m = makeShell('#7ddccf', '#c9c2ff', 0.02, 2.1)
    m.wireframe = true
    return m
  }, [])
  const glowMat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#9ff0e4') }, uGlow: { value: 1 } },
    vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [])
  const particles = useMemo(() => {
    const n = low ? 150 : 420
    const pos = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const ring = i % 3
      const r = 1.45 + ring * 0.22 + (Math.sin(i * 12.9898) * 0.5 + 0.5) * 0.08
      const a = (i / n) * Math.PI * 2 * 7 + ring
      pos[i * 3] = Math.cos(a) * r
      pos[i * 3 + 1] = Math.sin(a * 0.5) * 0.06 * (ring + 1)
      pos[i * 3 + 2] = Math.sin(a) * r
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return g
  }, [low])
  const pMat = useMemo(() => new THREE.PointsMaterial({ color: '#bfeee7', size: low ? 0.022 : 0.016, transparent: true,
    opacity: 0.55, depthWrite: false, sizeAttenuation: true }), [low])

  useEffect(() => () => {
    [outer, inner, particles].forEach((g) => g.dispose())
    ;[outerMat, innerMat, glowMat, pMat].forEach((m) => m.dispose())
  }, [outer, inner, particles, outerMat, innerMat, glowMat, pMat])

  useFrame((s, dt) => {
    const delta = Math.min(dt, 0.1)
    // Shaders compile on the first draw; report readiness once a frame has actually been presented.
    if (drawn.current < 2 && ++drawn.current === 2) onReady?.()
    fpsAcc.current.t += dt
    fpsAcc.current.frames += 1
    if (fpsAcc.current.t >= 1) {
      sceneBus.perf.fps = Math.round(fpsAcc.current.frames / fpsAcc.current.t)
      fpsAcc.current = { t: 0, frames: 0 }
    }
    const st = sceneBus.state
    const tgt = TARGETS[st]
    const k = reduced ? 1 : 1 - Math.pow(0.02, delta)
    const c = cur.current
    sceneBus.speechPulse *= Math.pow(0.08, delta)
    const live = st === 'listening' ? sceneBus.micLevel * 0.12 : st === 'asking' ? sceneBus.speechPulse * 0.07 : 0
    c.amp += (tgt.amp + live - c.amp) * k
    c.spin += (tgt.spin - c.spin) * k
    c.glow += (tgt.glow - c.glow) * k
    c.breathe += (tgt.breathe - c.breathe) * k
    const t = s.clock.elapsedTime
    const motion = reduced ? 0 : 1
    for (const m of [outerMat, innerMat]) {
      m.uniforms.uTime!.value = t * motion
      m.uniforms.uAmp!.value = c.amp * (motion || 0.4)
      m.uniforms.uGlow!.value = c.glow
    }
    glowMat.uniforms.uGlow!.value = c.glow
    const breath = 1 + Math.sin(t * c.breathe * 2) * 0.018 * motion
    if (group.current) {
      group.current.scale.setScalar(breath)
      group.current.rotation.y += c.spin * delta * motion
      const since = (performance.now() - sceneBus.ackAt) / 1000
      group.current.rotation.x = since < 1.1 && !reduced ? Math.sin(since * Math.PI * 2.2) * 0.12 * Math.exp(-since * 2.6) : 0
    }
    if (rings.current) rings.current.rotation.y -= c.spin * 0.6 * delta * motion
    if (core.current) core.current.scale.setScalar(0.3 * (1 + live * 1.6))
    if (reduced || st === 'paused') invalidate()
  })

  return (
    <group>
      <mesh ref={glowRef} material={glowMat} position={[0, 0, -0.6]}>
        <planeGeometry args={[4.2, 4.2]} />
      </mesh>
      <group ref={group}>
        <mesh geometry={outer} material={outerMat} />
        <mesh geometry={inner} material={innerMat} />
        <mesh ref={core} scale={0.3}>
          <sphereGeometry args={[1, 32, 32]} />
          <meshBasicMaterial color="#e9fffb" />
        </mesh>
      </group>
      <group ref={rings} rotation={[0.32, 0, 0.12]}>
        <points geometry={particles} material={pMat} />
      </group>
    </group>
  )
}

export default function NeuralPresence({ reduced, quality, onFail, onReady }: {
  reduced: boolean
  quality: 'auto' | 'high' | 'low'
  onFail: (reason: string) => void
  onReady?: () => void
}) {
  const [low, setLow] = useState(quality === 'low')
  const [hidden, setHidden] = useState(typeof document !== 'undefined' && document.hidden)
  useEffect(() => {
    const on = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  useEffect(() => { setLow(quality === 'low') }, [quality])
  useEffect(() => {
    sceneBus.perf.mode = '3d'
    sceneBus.perf.reduced = reduced
    sceneBus.perf.quality = low ? 'low' : 'high'
  }, [reduced, low])
  return (
    <Canvas
      dpr={low ? [1, 1] : [1, 1.5]}
      camera={{ position: [0, 0, 4.4], fov: 38 }}
      gl={{ antialias: !low, alpha: true, powerPreference: 'default' }}
      frameloop={hidden ? 'never' : reduced ? 'demand' : 'always'}
      onCreated={({ gl }) => {
        sceneBus.perf.renderer = gl.getContext() instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL'
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail('WebGL context lost') }, { once: true })
      }}
      aria-hidden
    >
      {quality === 'auto' && <PerformanceMonitor onDecline={() => setLow(true)} flipflops={2} />}
      <Presence low={low} reduced={reduced} onReady={onReady} />
    </Canvas>
  )
}
