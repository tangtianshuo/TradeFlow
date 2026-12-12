/*
 * 作者: Harley-xk
 * 创建: 2026-09-28
 *
 * 描述: 角色接口封装：分页 / 启用全量列表 / CRUD / 权限分配（菜单由路由生成，分配即纯权限点勾选）
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 角色信息（后端 RoleVo） */
export interface RoleVO {
  id: string
  name: string
  code: string
  /** 数据范围：0=全部数据、1=按授权站点、2=按团队、3=仅本人 */
  dataScope: number
  sort: number
  status: boolean
  remark: string | null
  createTime: number
}

/** 角色数据范围常量 */
export const ROLE_DATA_SCOPE = {
  ALL: 0,
  SITE: 1,
  TEAM: 2,
  SELF: 3,
} as const

export interface RoleDataScopeOption {
  value: number
  label: string
  description: string
  tagType: 'danger' | 'warning' | 'success' | 'info'
}

export const ROLE_DATA_SCOPE_OPTIONS: readonly RoleDataScopeOption[] = [
  { value: ROLE_DATA_SCOPE.ALL, label: '全部数据', description: '全企业跨站、跨团队数据', tagType: 'danger' },
  { value: ROLE_DATA_SCOPE.SITE, label: '按授权站点', description: '仅限用户已授权站点数据', tagType: 'warning' },
  { value: ROLE_DATA_SCOPE.TEAM, label: '按团队', description: '本部门及全部子部门数据', tagType: 'success' },
  { value: ROLE_DATA_SCOPE.SELF, label: '仅本人', description: '仅本人负责或创建的数据', tagType: 'info' },
]

const DATA_SCOPE_MAP = new Map<number, RoleDataScopeOption>(
  ROLE_DATA_SCOPE_OPTIONS.map(item => [item.value, item]),
)

/** 解析数据范围展示元数据（未知值兜底） */
export function getDataScopeMeta(dataScope: number | undefined): {
  label: string
  tagType: 'danger' | 'warning' | 'success' | 'info'
} {
  const matched = dataScope !== undefined ? DATA_SCOPE_MAP.get(dataScope) : undefined
  if (matched) {
    return { label: matched.label, tagType: matched.tagType }
  }
  return { label: dataScope === undefined ? '-' : `未知(${dataScope})`, tagType: 'info' }
}

/** 角色创建请求（code 创建后不可改；super_admin 为保留字） */
export interface RoleCreateData {
  name: string
  code: string
  dataScope: number
  sort?: number
  remark?: string
}

/** 角色更新请求（内置角色保护，后端拒绝 super_admin） */
export interface RoleUpdateData {
  id: string
  name: string
  dataScope: number
  status: boolean
  sort?: number
  remark?: string
}

/** 角色分页查询条件 */
export interface RolePageParam extends Partial<PageParam> {
  name?: string
  status?: boolean
}

export async function getRolePage(params: RolePageParam): Promise<PageResult<RoleVO>> {
  const { data } = await http.get<PageResult<RoleVO>>('/system/role/page', { params })
  return data
}

/** 启用角色全量列表（用户管理分配角色弹窗的下拉数据源） */
export async function getEnabledRoleList(): Promise<RoleVO[]> {
  const { data } = await http.get<RoleVO[]>('/system/role/list')
  return data!
}

export async function createRole(payload: RoleCreateData): Promise<string> {
  const { data } = await http.post<string>('/system/role/create', payload)
  return data!
}

export async function updateRole(payload: RoleUpdateData): Promise<void> {
  await http.put<null>('/system/role/update', payload)
}

export async function deleteRole(id: string): Promise<void> {
  await http.delete<null>(`/system/role/delete/${id}`)
}

/** 查询角色已分配权限串（分配弹窗回显） */
export async function getRolePermissions(id: string): Promise<string[]> {
  const { data } = await http.get<string[]>(`/system/role/${id}/permissions`)
  return data!
}

/** 分配权限（permissions 为目标全集，后端差集增量绑定并逐串校验注册表；body 须带 id） */
export async function assignRolePermissions(id: string, permissions: string[]): Promise<void> {
  await http.put<null>(`/system/role/${id}/permissions`, { id, permissions })
}
