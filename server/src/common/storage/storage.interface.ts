/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 统一存储抽象与路径契约：严格隔离 public/{siteId}/... 与 private/...，防止路径穿越
 */
export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE')

export interface PutObjectOptions {
  contentType?: string
}

export interface StoredObjectMeta {
  key: string
  size: number
  isPublic: boolean
}

export interface StorageService {
  /** 写入对象（仅允许 public/ 或 private/ 前缀） */
  putObject(key: string, data: Buffer, options?: PutObjectOptions): Promise<StoredObjectMeta>
  /** 读取对象内容 */
  getObject(key: string): Promise<Buffer>
  /** 删除对象（不存在时静默成功） */
  deleteObject(key: string): Promise<void>
  /** 判断对象是否存在 */
  exists(key: string): Promise<boolean>
  /** 获取公开对象的访问 URL；私有对象必须经后端鉴权接口获取，调用此方法直接抛错 */
  getPublicUrl(key: string): string
  /** 为已鉴权的请求生成短时签名下载 URL（不支持签名直链的驱动返回 null，由后端流式下载） */
  getSignedDownloadUrl?(
    key: string,
    expiresInSeconds?: number,
    filename?: string,
    disposition?: 'inline' | 'attachment',
  ): Promise<string | null>
}

/**
 * 校验并规范化对象存储键：
 * - 只允许 `public/<非空段>/...` 与 `private/<非空段>/...`
 * - 拒绝 `..`、`.`、反斜杠、空字符、首尾多余斜杠及空分段
 */
export function normalizeStorageKey(rawKey: string): string {
  if (!rawKey || rawKey.includes('\0') || rawKey.includes('\\'))
    throw new Error(`非法存储键：${rawKey}`)

  const trimmed = rawKey.replace(/^\/+/, '')
  const segments = trimmed.split('/')
  if (segments.length < 2)
    throw new Error(`存储键必须包含作用域前缀与文件路径：${rawKey}`)

  const scope = segments[0]
  if (scope !== 'public' && scope !== 'private')
    throw new Error(`存储键必须以 public/ 或 private/ 开头：${rawKey}`)

  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..')
      throw new Error(`存储键包含非法路径片段：${rawKey}`)
  }

  return segments.join('/')
}
