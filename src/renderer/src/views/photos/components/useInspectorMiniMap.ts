/**
 * PhotoInspector · GPS 迷你地图生命周期与城市反查。
 * 从 PhotoInspector.vue 拆出。
 */
import { ref, watch, nextTick, onUnmounted, type Ref } from 'vue'
import { Map as MLMap, Marker } from 'maplibre-gl'
import type { Photo } from '../../../types/photo'

/* eslint-disable @typescript-eslint/explicit-function-return-type */
export function useInspectorMiniMap(opts: {
  single: Ref<Photo | null>
  hasGps: Ref<boolean>
  inspectorCollapsed: Ref<Record<string, boolean>>
  theme: Ref<string>
}) {
  const { single, hasGps, inspectorCollapsed, theme } = opts
  const miniMapEl = ref<HTMLDivElement | null>(null)
  let miniMap: MLMap | null = null

  /** 城市标签（Nominatim 反查，失败静默） */
  const cityLabel = ref('')

  function isDarkNow(): boolean {
    if (theme.value === 'dark') return true
    if (theme.value === 'light') return false
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }

  function destroyMiniMap(): void {
    miniMap?.remove()
    miniMap = null
  }

  function initMiniMap(): void {
    const p = single.value
    if (!miniMapEl.value || !p || p.latitude == null || p.longitude == null) return
    destroyMiniMap()
    const tile = isDarkNow() ? 'dark_all' : 'light_all'
    miniMap = new MLMap({
      container: miniMapEl.value,
      style: {
        version: 8,
        sources: {
          carto: {
            type: 'raster',
            tiles: [
              `https://a.basemaps.cartocdn.com/${tile}/{z}/{x}/{y}@2x.png`,
              `https://b.basemaps.cartocdn.com/${tile}/{z}/{x}/{y}@2x.png`,
              `https://c.basemaps.cartocdn.com/${tile}/{z}/{x}/{y}@2x.png`
            ],
            tileSize: 256,
            attribution: '© OpenStreetMap contributors © CARTO',
            maxzoom: 20
          }
        },
        layers: [{ id: 'basemap', type: 'raster', source: 'carto' }]
      },
      center: [p.longitude, p.latitude],
      zoom: 10,
      // 小地图仅供定位，禁用交互让点击落到覆盖层（跳地图视图）
      interactive: false,
      attributionControl: false
    })
    miniMap.on('load', () => {
      if (!miniMap) return
      new Marker({ color: '#10b981' })
        .setLngLat([p.longitude as number, p.latitude as number])
        .addTo(miniMap)
    })
  }

  // 选中项 / GPS / EXIF 折叠态变化时重建迷你地图并反查城市（审查 P2-14：
  // 旧 watch 依赖缺折叠态——折叠后容器 v-if 卸载导致旧 maplibre 实例泄漏、
  // 重新展开后地图永久空白）
  watch(
    () => [single.value?.id, hasGps.value, inspectorCollapsed.value.exif] as const,
    async ([id, gps, exifOpen]) => {
      cityLabel.value = ''
      if (!id || !gps || !exifOpen) {
        destroyMiniMap()
        return
      }
      const p = single.value
      await nextTick()
      initMiniMap()
      if (p?.latitude == null || p?.longitude == null) return
      const info = await window.api.photos.reverseGeocode(p.latitude, p.longitude).catch(() => null)
      // 异步期间可能已切换选中项
      if (info && single.value?.id === id) cityLabel.value = info.city
    },
    { immediate: true }
  )

  onUnmounted(destroyMiniMap)

  return { miniMapEl, cityLabel, destroyMiniMap, initMiniMap }
}
