<script setup lang="ts">
/**
 * 3D 模型内置预览（three.js 按需懒加载）。
 *
 * 支持 glb/gltf（单文件/内嵌资源，含 Draco/Meshopt 压缩）、obj、stl、ply、3mf、3ds；
 * 读取走 rawfile:// 库内素材协议，渲染层不接触任意路径。
 * three.js 与加载器全部动态 import，仅在打开 3D 素材时才拉取对应分包。
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NButton, NSwitch } from 'naive-ui'
import type * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three/examples/jsm/controls/OrbitControls.js'
import PreviewFailureCard from './PreviewFailureCard.vue'
import type { Photo } from '../../../types/photo'
import { mediaUrl } from '@renderer/utils/mediaPath'
import {
  formatModelStats,
  MAX_MODEL_PREVIEW_BYTES,
  model3DExtOf,
  model3DExternalResourceNote,
  model3DFormatLabel
} from '@shared/model3d'

const props = defineProps<{ photo: Photo }>()

const host = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const error = ref('')
const stats = ref('')
const note = ref('')
const autoRotate = ref(true)
const formatLabel = ref('')
const textured = ref(false)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControlsImpl | null = null
let modelRoot: THREE.Object3D | null = null
let resizeObs: ResizeObserver | null = null
let raf = 0
let mounted = false
let disposed = false
let requestSeq = 0

const CAMERA_POS = { x: 2.6, y: 1.9, z: 3.1 } as const

function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object' && 'isTexture' in value) {
      ;(value as THREE.Texture).dispose()
    }
  }
  material.dispose()
}

function disposeObject(root: THREE.Object3D | null): void {
  if (!root) return
  root.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry?.dispose()
    if (Array.isArray(mesh.material)) mesh.material.forEach(disposeMaterial)
    else if (mesh.material) disposeMaterial(mesh.material)
  })
}

function teardown(): void {
  cancelAnimationFrame(raf)
  raf = 0
  resizeObs?.disconnect()
  resizeObs = null
  controls?.dispose()
  controls = null
  if (renderer) {
    renderer.setAnimationLoop(null)
    renderer.dispose()
    renderer.domElement.remove()
    renderer = null
  }
  disposeObject(modelRoot)
  modelRoot = null
  scene = null
  camera = null
  if (host.value) host.value.replaceChildren()
}

function countStats(root: THREE.Object3D): { meshes: number; vertices: number; triangles: number } {
  let meshes = 0
  let vertices = 0
  let triangles = 0
  root.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    meshes += 1
    const pos = mesh.geometry.getAttribute('position')
    vertices += pos ? pos.count : 0
    const index = mesh.geometry.getIndex()
    triangles += index ? index.count / 3 : pos ? pos.count / 3 : 0
  })
  return { meshes, vertices, triangles }
}

async function parseModel(ext: string, buffer: ArrayBuffer): Promise<THREE.Object3D> {
  const THREE = await import('three')
  if (ext === 'glb' || ext === 'gltf') {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
    const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js')
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
    const loader = new GLTFLoader()
    const dracoLoader = new DRACOLoader()
    loader.setDRACOLoader(dracoLoader)
    loader.setMeshoptDecoder(MeshoptDecoder)
    const payload = ext === 'gltf' ? new TextDecoder().decode(buffer) : buffer
    try {
      const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) => {
        loader.parse(
          payload,
          '',
          (result) => resolve(result as unknown as { scene: THREE.Object3D }),
          (err: unknown) => reject(err instanceof Error ? err : new Error('glTF 解析失败'))
        )
      })
      return gltf.scene
    } finally {
      dracoLoader.dispose()
    }
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
    return new OBJLoader().parse(new TextDecoder().decode(buffer))
  }
  if (ext === 'stl') {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
    const geometry = new STLLoader().parse(buffer)
    return new THREE.Mesh(geometry)
  }
  if (ext === 'ply') {
    const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
    const geometry = new PLYLoader().parse(buffer)
    return new THREE.Mesh(geometry)
  }
  if (ext === '3mf') {
    const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
    return new ThreeMFLoader().parse(buffer)
  }
  if (ext === '3ds') {
    const { TDSLoader } = await import('three/examples/jsm/loaders/TDSLoader.js')
    return new TDSLoader().parse(buffer, '')
  }
  throw new Error(`暂不支持 .${ext} 的 3D 预览`)
}

async function load(): Promise<void> {
  const seq = ++requestSeq
  teardown()
  loading.value = true
  error.value = ''
  stats.value = ''
  note.value = ''
  formatLabel.value = ''
  textured.value = false
  const photo = props.photo
  const ext = model3DExtOf(photo.fileName)
  if (!ext) {
    error.value = '该文件不是受支持的 3D 模型格式。'
    loading.value = false
    return
  }
  formatLabel.value = model3DFormatLabel(ext)
  note.value = model3DExternalResourceNote(ext)
  if (photo.fileSize > MAX_MODEL_PREVIEW_BYTES) {
    error.value = `模型超过 ${Math.round(MAX_MODEL_PREVIEW_BYTES / 1024 / 1024)}MB，已跳过内置预览；可用系统应用打开。`
    loading.value = false
    return
  }
  if (photo.fileSize === 0) {
    error.value = '模型文件为空。'
    loading.value = false
    return
  }
  try {
    const res = await fetch(mediaUrl('rawfile', photo.filePath))
    if (!res.ok) throw new Error(`读取模型文件失败（HTTP ${res.status}）`)
    const buffer = await res.arrayBuffer()
    if (seq !== requestSeq) return
    const THREE = await import('three')
    const root = await parseModel(ext, buffer)
    if (seq !== requestSeq) {
      disposeObject(root)
      return
    }

    const statsValue = countStats(root)
    if (statsValue.meshes === 0 || statsValue.vertices === 0) {
      disposeObject(root)
      throw new Error('模型中没有可显示的网格几何体。')
    }

    // 无材质的 OBJ/STL/PLY 等统一补默认 PBR 材质，确保灯光下可见
    let hasTexture = false
    root.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      if (!mesh.material) {
        mesh.material = new THREE.MeshStandardMaterial({
          color: 0xb9c4d6,
          metalness: 0.1,
          roughness: 0.65
        })
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) {
        if (!m) continue
        if ('side' in m) m.side = THREE.DoubleSide
        if ('map' in m && m.map) hasTexture = true
      }
    })
    textured.value = hasTexture

    await nextTick()
    if (seq !== requestSeq || !host.value) {
      disposeObject(root)
      return
    }

    const box = new THREE.Box3().setFromObject(root)
    if (box.isEmpty()) {
      disposeObject(root)
      throw new Error('模型包围盒为空，无法计算视角。')
    }
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z) || 1
    const scale = 2.4 / maxDim

    const wrapper = new THREE.Group()
    root.position.sub(center)
    wrapper.add(root)
    wrapper.scale.setScalar(scale)

    scene = new THREE.Scene()
    scene.add(wrapper)
    modelRoot = wrapper

    const grid = new THREE.GridHelper(6, 12, 0x6b7280, 0x343a46)
    const gridMat = grid.material as THREE.Material
    gridMat.transparent = true
    gridMat.opacity = 0.32
    grid.position.y = -(size.y * scale) / 2 - 0.002
    scene.add(grid)

    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4252, 1.5))
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1)
    keyLight.position.set(3, 5, 4)
    scene.add(keyLight)
    const fillLight = new THREE.DirectionalLight(0xcfe0ff, 0.8)
    fillLight.position.set(-4, -2, -3)
    scene.add(fillLight)

    camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, host.value.clientWidth) / Math.max(1, host.value.clientHeight),
      0.01,
      100
    )
    camera.position.set(CAMERA_POS.x, CAMERA_POS.y, CAMERA_POS.z)

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(
      Math.max(1, host.value.clientWidth),
      Math.max(1, host.value.clientHeight),
      false
    )
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    host.value.appendChild(renderer.domElement)

    const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js')
    if (seq !== requestSeq) return
    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.autoRotate = autoRotate.value
    controls.autoRotateSpeed = 1.2
    controls.minDistance = 0.4
    controls.maxDistance = 30
    controls.target.set(0, 0, 0)
    controls.update()

    resizeObs = new ResizeObserver(() => {
      if (!host.value || !renderer || !camera) return
      const w = Math.max(1, host.value.clientWidth)
      const h = Math.max(1, host.value.clientHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
    })
    resizeObs.observe(host.value)

    const tick = (): void => {
      if (disposed || !renderer || !scene || !camera || !controls) return
      raf = requestAnimationFrame(tick)
      controls.update()
      renderer.render(scene, camera)
    }
    tick()

    stats.value = formatModelStats(statsValue)
    loading.value = false
  } catch (err) {
    if (seq !== requestSeq) return
    teardown()
    loading.value = false
    error.value = err instanceof Error ? err.message : '3D 模型解析失败'
  }
}

function resetView(): void {
  if (!camera || !controls) return
  camera.position.set(CAMERA_POS.x, CAMERA_POS.y, CAMERA_POS.z)
  controls.target.set(0, 0, 0)
  controls.update()
}

watch(autoRotate, (value) => {
  if (controls) controls.autoRotate = value
})

watch(
  () => props.photo.id,
  () => {
    if (mounted) void load()
  }
)

onMounted(() => {
  mounted = true
  void load()
})

onBeforeUnmount(() => {
  disposed = true
  requestSeq += 1
  teardown()
})
</script>

<template>
  <div v-if="error" class="flex w-full max-w-xl justify-center" data-test="model3d-error">
    <PreviewFailureCard
      title="3D 模型预览失败"
      :reason="error"
      :file-path="photo.filePath"
      :file-name="photo.fileName"
    />
  </div>
  <div
    v-else
    class="flex h-full min-h-0 w-full max-w-5xl flex-col gap-2"
    data-test="model3d-preview"
    :data-textured="textured ? 'true' : 'false'"
  >
    <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-300">
      <div class="flex min-w-0 items-center gap-2">
        <span class="truncate font-medium">{{ photo.fileName }}</span>
        <span class="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-2xs text-gray-300">
          3D · {{ formatLabel }}
        </span>
        <span v-if="stats" class="shrink-0 text-2xs text-gray-400" data-test="model3d-stats">{{
          stats
        }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <label class="flex items-center gap-1.5 text-2xs text-gray-300">
          <NSwitch v-model:value="autoRotate" size="small" aria-label="自动旋转" />
          自动旋转
        </label>
        <NButton size="tiny" secondary data-test="model3d-reset" @click="resetView">
          重置视角
        </NButton>
      </div>
    </div>
    <div
      class="relative min-h-0 w-full flex-1 overflow-hidden rounded-lg border border-white/10 bg-[#14161a]"
    >
      <div
        ref="host"
        class="absolute inset-0"
        data-test="model3d-canvas-host"
        aria-label="3D 模型预览画布"
      />
      <div
        v-if="loading"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-gray-300"
        data-test="model3d-loading"
      >
        <span>正在解析 3D 模型…</span>
      </div>
      <p
        v-if="note"
        class="pointer-events-none absolute bottom-2 left-3 right-3 text-center text-2xs text-gray-400"
      >
        {{ note }}
      </p>
    </div>
    <p class="text-center text-2xs text-gray-500">
      拖拽旋转 · 滚轮缩放 · 右键平移（three.js 内置预览，仅加载单文件/内嵌资源）
    </p>
  </div>
</template>
