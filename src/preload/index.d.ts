import type { ImportDuplicatePolicy, ImportFailure, ImportReport } from '@shared/importTypes'
import type { AiTagPolicy } from '@shared/aiTags'
import type { CoreAPI } from './api/core'
import type { LibraryAPI } from './api/library'
import type { AiAPI } from './api/ai'
import type { PhotosAPI } from './api/photos'
import type { MediaAPI } from './api/media'
import type { UiAPI } from './api/ui'
import type { FrondAPI } from './api/frond'

export type { ImportDuplicatePolicy, ImportFailure, ImportReport }
export type { AiTagPolicy }
export * from './types'

// API 的方法声明按领域拆到 ./api/*.d.ts，这里组合成完整接口。
export interface API
  extends CoreAPI, LibraryAPI, AiAPI, PhotosAPI, MediaAPI, UiAPI, FrondAPI {}

declare global {
  interface Window {
    api: API
  }
}
