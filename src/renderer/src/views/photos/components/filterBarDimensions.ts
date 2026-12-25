/**
 * FilterBar 维度激活判定与单维度清除（纯逻辑，从 useFilterBar 拆出）。
 */
import type { useLibraryTabs } from '@renderer/stores/libraryTabs'
import type { DimensionId } from '../constants/filterDimensions'

type TabState = ReturnType<typeof useLibraryTabs>['active']

export function isDimensionActive(tab: TabState, id: DimensionId): boolean {
  switch (id) {
    case 'color':
      return !!tab.colorFilter || !!tab.colorClose
    case 'tags':
      return tab.tagFilter.length > 0 || tab.tagExclude.length > 0 || tab.untaggedOnly
    case 'folders':
      return !!tab.folderFilter || tab.folderFilterIds.length > 0 || tab.folderExcludeIds.length > 0
    case 'shape':
      return tab.shapeInclude.length > 0 || tab.shapeExclude.length > 0 || !!tab.ratioFilter
    case 'rating':
      return tab.ratingInclude.length > 0 || tab.ratingExclude.length > 0
    case 'format':
      return tab.formatInclude.length > 0 || tab.formatExclude.length > 0
    case 'resolution':
      return !!tab.resolutionFilter
    case 'size':
      return !!tab.sizeRange
    case 'duration':
      return !!tab.durationRange
    case 'notes':
      return !!tab.noteKeyword
    case 'annotations':
      return !!tab.annotationFilter
    case 'fontInstalled':
      return !!tab.fontInstalledFilter
    case 'url':
      return !!tab.urlKeyword
    case 'time':
      return !!tab.timeFilter || !!tab.customTime
    case 'modifiedDate':
      return !!tab.modifiedTimeRange
    case 'aiImage':
    case 'aiSemantic':
      return false
  }
}

export function clearDimensionFilters(tab: TabState, id: DimensionId): void {
  switch (id) {
    case 'color':
      tab.colorFilter = null
      tab.colorClose = null
      break
    case 'tags':
      tab.tagFilter = []
      tab.tagExclude = []
      tab.untaggedOnly = false
      break
    case 'folders':
      tab.folderFilter = ''
      tab.folderFilterIds = []
      tab.folderExcludeIds = []
      break
    case 'shape':
      tab.shapeInclude = []
      tab.shapeExclude = []
      tab.ratioFilter = null
      break
    case 'rating':
      tab.ratingInclude = []
      tab.ratingExclude = []
      break
    case 'format':
      tab.formatInclude = []
      tab.formatExclude = []
      break
    case 'resolution':
      tab.resolutionFilter = ''
      break
    case 'size':
      tab.sizeRange = null
      break
    case 'duration':
      tab.durationRange = null
      break
    case 'notes':
      tab.noteKeyword = ''
      break
    case 'annotations':
      tab.annotationFilter = ''
      break
    case 'fontInstalled':
      tab.fontInstalledFilter = ''
      break
    case 'url':
      tab.urlKeyword = ''
      break
    case 'time':
      tab.timeFilter = ''
      tab.customTime = null
      break
    case 'modifiedDate':
      tab.modifiedTimeRange = null
      break
    case 'aiImage':
    case 'aiSemantic':
      break
  }
}
