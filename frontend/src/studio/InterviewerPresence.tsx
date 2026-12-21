import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Character } from './characters'
import { Blinker, Gaze, ListeningNods, MOODS, MOUTH_TARGETS, nod, stepMouth } from './face'
import { sceneBus } from './sceneBus'

/**
 * A 3D interviewer framed like a video call. The body plays a motion-captured seated clip; the head and eyes are then
 * steered back to the camera so the person keeps looking at you. Lips follow the audio that is actually playing.
 */

const FOV = 22
const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)

function Lights() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04)
    scene.environment = env.texture
    scene.environmentIntensity = 0.5
    room.dispose()
    pmrem.dispose()
    return () => { scene.environment = null; env.dispose() }
  }, [gl, scene])
  return (
    <>
      <directionalLight color="#fff1e2" intensity={1.65} position={[-1.3, 2.3, 2.2]} />
      <directionalLight color="#dbe7ff" intensity={0.5} position={[2.2, 1.6, 1.4]} />
      <directionalLight color="#bfe9ff" intensity={0.9} position={[0.8, 2.2, -2]} />
    </>
  )
}

type Morphs = { mesh: THREE.SkinnedMesh; index: Record<string, number> }

function Person({ character, reduced, low, onReady, onSlow }: { character: Character; reduced: boolean; low: boolean; onReady?: () => void; onSlow: () => void }) {
  const gltf = useLoader(GLTFLoader, character.model)
  const { camera, invalidate } = useThree()

  const rig = useMemo(() => {
    const root = gltf.scene
    const morphs: Morphs[] = []
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (!m.isSkinnedMesh) return
      m.frustumCulled = false
      if (m.morphTargetDictionary && m.morphTargetInfluences) morphs.push({ mesh: m, index: m.morphTargetDictionary })
      const mat = m.material as THREE.MeshStandardMaterial
      if (mat.map) mat.map.anisotropy = 8
      if (mat.name === 'opacity') { mat.alphaTest = 0.25; mat.depthWrite = true } // hair strands
      if (mat.name === 'glasses') { mat.depthWrite = false; m.renderOrder = 2 }
    })
    const bone = (n: string) => {
      const b = root.getObjectByName(n)
      if (!b) throw new Error(`character is missing ${n}`)
      return b
    }
    const bones = { head: bone('Bip01_Head'), neck: bone('Bip01_Neck'), spine: bone('Bip01_Spine1'), left: bone('Bip01_LEye'), right: bone('Bip01_REye') }
    const mixer = new THREE.AnimationMixer(root)
    // How each bone sits in the file, facing straight ahead. Kept on the model because React may run this twice.
    root.updateMatrixWorld(true)
    const rest = (root.userData.rest ??= Object.fromEntries(
      Object.entries(bones).map(([k, b]) => [k, b.getWorldQuaternion(new THREE.Quaternion())]))) as Record<keyof typeof bones, THREE.Quaternion>
    const clip = gltf.animations[0]
    if (clip) mixer.clipAction(clip).play()
    mixer.update(0.5)
    root.updateMatrixWorld(true)
    const face = bones.left.getWorldPosition(new THREE.Vector3()).add(bones.right.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5)
    return { root, morphs, bones, rest, mixer, face }
  }, [gltf])

  const act = useRef({
    t: 0, mouth: MOUTH_TARGETS.map(() => 0), mood: { ...MOODS.idle }, speak: 0,
    blink: new Blinker(), gaze: new Gaze(), nods: new ListeningNods(), sway: Math.random() * 100,
    spineBase: new THREE.Quaternion(), spineSet: new THREE.Quaternion(0, 0, 0, 0),
    drawn: 0, fps: { t: 0, n: 0, slow: 0 },
  })
  const q = useMemo(() => ({ a: new THREE.Quaternion(), b: new THREE.Quaternion(), c: new THREE.Quaternion() }), [])

  // Frame head and shoulders, whatever this person's height or the shape of the window.
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const place = () => {
      const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
      const tall = cam.aspect < 1.15 ? 0.54 : 0.47 // metres of the person shown from top to bottom
      const d = tall / 2 / half
      cam.position.set(rig.face.x, rig.face.y + 0.02, rig.face.z + d)
      cam.lookAt(rig.face.x, rig.face.y - tall * 0.11, rig.face.z)
      cam.updateProjectionMatrix()
    }
    place()
    invalidate()
  }, [camera, rig, invalidate])

  useEffect(() => () => {
    rig.mixer.stopAllAction()
    rig.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (!m.isSkinnedMesh) return
      m.geometry.dispose()
      const mat = m.material as THREE.MeshStandardMaterial
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) t?.dispose()
      mat.dispose()
    })
    useLoader.clear(GLTFLoader, character.model)
  }, [rig, character.model])

  /** Turn a bone so that, in the world, it faces `want`; `k` = how much of the captured motion to override. */
  const steer = (b: THREE.Object3D, want: THREE.Quaternion, k: number) => {
    b.getWorldQuaternion(q.a).slerp(want, k)
    b.parent!.getWorldQuaternion(q.b).invert()
    b.quaternion.copy(q.b.multiply(q.a))
    b.updateMatrixWorld(true)
  }
  const turned = (rest: THREE.Quaternion, yaw: number, pitch: number, roll: number) => {
    q.c.setFromAxisAngle(Y, yaw)
    q.c.multiply(q.a.setFromAxisAngle(X, pitch)).multiply(q.b.setFromAxisAngle(Z, roll))
    return q.c.multiply(rest)
  }

  useFrame((_, raw) => {
    const s = act.current
    const dt = Math.min(raw, 0.1)
    if (s.drawn < 3 && ++s.drawn === 3) onReady?.()
    if (raw < 1) { // ignore the gap after a hidden tab
      s.fps.t += raw
      s.fps.n += 1
      if (s.fps.t >= 1) {
        const fps = s.fps.n / s.fps.t
        sceneBus.perf.fps = Math.round(fps)
        s.fps.slow = low && fps < 9 && !reduced ? s.fps.slow + 1 : 0
        s.fps.t = s.fps.n = 0
        if (s.fps.slow >= 5) onSlow()
      }
    }
    const st = sceneBus.state
    const speaking = sceneBus.mouth !== null
    const shape = sceneBus.mouth?.() ?? 0
    s.t += dt
    const still = reduced ? 0 : 1
    const ease = reduced ? 1 : 1 - Math.exp(-3.5 * dt)

    // Body
    rig.mixer.update(reduced ? 0 : dt * (st === 'paused' ? 0.35 : 0.85))
    rig.root.updateMatrixWorld(true)
    const mood = MOODS[st]
    for (const k of ['smile', 'brow', 'squint', 'lean', 'tilt'] as const) s.mood[k] += (mood[k] - s.mood[k]) * ease
    s.speak += ((speaking && shape ? 1 : 0) - s.speak) * (1 - Math.exp(-4 * dt))

    // Head: mostly on you, with slow drift, a little livelier while talking.
    const w = s.sway + s.t
    const live = (0.35 + s.speak * 0.9) * still
    const yaw = (Math.sin(w * 0.43) * 0.03 + Math.sin(w * 1.13) * 0.014) * live
    const pitch = (Math.sin(w * 0.57 + 1) * 0.014 + Math.sin(w * 1.9) * 0.012 * s.speak) * live
    const roll = Math.sin(w * 0.37 + 2) * 0.016 * live + s.mood.tilt
    const ack = reduced ? 0 : nod((performance.now() - sceneBus.ackAt) / 1000)
    const bob = (reduced ? 0 : s.nods.step(s.t, dt, st, sceneBus.micLevel)) + ack
    const down = st === 'thinking' ? 0.07 * still : 0
    // The mixer only rewrites a bone whose value changed, so always lean from the captured pose, never from the last lean.
    const spine = rig.bones.spine
    if (!spine.quaternion.equals(s.spineSet)) s.spineBase.copy(spine.quaternion)
    spine.quaternion.copy(s.spineBase)
    spine.rotateOnWorldAxis(X, s.mood.lean)
    s.spineSet.copy(spine.quaternion)
    spine.updateMatrixWorld(true)
    steer(rig.bones.neck, turned(rig.rest.neck, yaw * 0.5, pitch * 0.5 + bob * 0.4 + down * 0.4, roll * 0.5), 0.75)
    steer(rig.bones.head, turned(rig.rest.head, yaw, pitch + bob + down, roll), 0.93)

    // Eyes hold your gaze even while the head moves.
    if (!reduced) s.gaze.step(s.t, dt, st)
    for (const side of ['left', 'right'] as const) steer(rig.bones[side], turned(rig.rest[side], s.gaze.yaw, s.gaze.pitch + down * 0.6, 0), 1)

    // Face
    stepMouth(s.mouth, reduced && !speaking ? 0 : shape, dt)
    const lid = reduced ? 0 : s.blink.at(s.t)
    const smile = s.mood.smile * (1 - s.speak * 0.45)
    const brow = s.mood.brow + s.speak * (0.5 + 0.5 * Math.sin(w * 2.1)) * 0.16 * still
    for (const { mesh, index } of rig.morphs) {
      const set = (n: string, v: number) => { const i = index[n]; if (i !== undefined) mesh.morphTargetInfluences![i] = v }
      MOUTH_TARGETS.forEach((m, i) => set(m.morph, s.mouth[i]!))
      set('eyeBlinkLeft', lid)
      set('eyeBlinkRight', lid)
      set('mouthSmileLeft', smile)
      set('mouthSmileRight', smile * 0.93) // nobody smiles perfectly evenly
      set('cheekSquintLeft', smile * 0.4)
      set('cheekSquintRight', smile * 0.4)
      set('browInnerUp', brow)
      set('browOuterUpLeft', brow * 0.7)
      set('browOuterUpRight', brow * 0.55)
      set('eyeSquintLeft', s.mood.squint)
      set('eyeSquintRight', s.mood.squint)
    }
    if (reduced && (speaking || s.drawn < 3 || s.mouth.some((v) => v > 0))) invalidate() // lips only, nothing else moves
  })

  // Reduced motion draws on demand, so wake the loop when speech starts.
  useEffect(() => {
    if (!reduced) return
    const t = setInterval(() => { if (sceneBus.mouth) invalidate() }, 120)
    invalidate()
    return () => clearInterval(t)
  }, [reduced, invalidate])

  return <primitive object={rig.root} />
}

export default function InterviewerPresence({ character, reduced, quality, onFail, onReady }: {
  character: Character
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
    sceneBus.perf.mode = 'person'
    sceneBus.perf.reduced = reduced
    sceneBus.perf.quality = low ? 'low' : 'high'
  }, [reduced, low])
  return (
    <Canvas
      dpr={low ? 1 : [1, 2]}
      camera={{ fov: FOV, near: 0.1, far: 20 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping }}
      frameloop={hidden ? 'never' : reduced ? 'demand' : 'always'}
      onCreated={({ gl }) => {
        sceneBus.perf.renderer = 'WebGL2'
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail('graphics were interrupted') }, { once: true })
      }}
      aria-hidden
    >
      {quality === 'auto' && <PerformanceMonitor onDecline={() => setLow(true)} flipflops={2} />}
      <Lights />
      <Person key={character.id} character={character} reduced={reduced} low={low || quality === 'low'} onReady={onReady} onSlow={() => onFail('this device is too slow for it')} />
    </Canvas>
  )
}
