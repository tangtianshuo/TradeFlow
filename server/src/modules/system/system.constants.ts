/*
 * 作者: Harley-xk
 * 创建: 2026-09-28
 *
 * 描述: system 模块内置数据约定：种子迁移与代码保护逻辑共用同一 id 常量（手写迁移 import 此处，杜绝两处漂移）
 */

// 说明：内置 id 一律取 v4 形态（00000000-0000-4000-8000-…）并保留末段序号便于辨认。
// 不能用 00000000-0000-0000-0000-… 形态：version 位为 0 不是合法 UUID 版本，
// validator.js（isUUID 'all' 正则要求版本位 [1-8]）会拒绝，DTO 的 @IsUUID() 校验将无法通过。
/** 内置管理员用户 id（种子迁移静态写入；仅作数据约定，不再用于代码层个体保护——保护语义见「最后超管保护」） */
export const ADMIN_USER_ID = '00000000-0000-4000-8000-000000000001'

/** 内置超级管理员角色 id（种子迁移静态写入；更新 / 删除 / 分配权限前校验拒绝） */
export const SUPER_ADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000002'

/** 内置超级管理员角色标识：权限全集 = 注册表 allCodes()，前端无特判（全集在后端读取侧收敛） */
export const SUPER_ADMIN_ROLE_CODE = 'super_admin'

// ===== PL-02 数据范围枚举与 P0 预置业务角色常量（与手写迁移同源） =====

/** 数据范围：全企业数据（跨站、跨团队） */
export const DATA_SCOPE_ALL = 0

/** 数据范围：按授权站点范围（system_user_site_scope） */
export const DATA_SCOPE_SITE = 1

/** 数据范围：按团队范围（所属部门及全部子部门树） */
export const DATA_SCOPE_TEAM = 2

/** 数据范围：仅本人负责或本人创建（最小权限默认值） */
export const DATA_SCOPE_SELF = 3

/** 有效数据范围字面量联合类型 */
export type DataScope = 0 | 1 | 2 | 3

/** P0 预置业务角色：老板 / 经营负责人 */
export const ROLE_BOSS_ID = '00000000-0000-4000-8000-000000000071'
export const ROLE_BOSS_CODE = 'boss'

/** P0 预置业务角色：站群运营 */
export const ROLE_SITE_OPS_ID = '00000000-0000-4000-8000-000000000072'
export const ROLE_SITE_OPS_CODE = 'site_ops'

/** P0 预置业务角色：销售主管 */
export const ROLE_SALES_MANAGER_ID = '00000000-0000-4000-8000-000000000073'
export const ROLE_SALES_MANAGER_CODE = 'sales_manager'

/** P0 预置业务角色：业务员 / 客户负责人 */
export const ROLE_SALES_REP_ID = '00000000-0000-4000-8000-000000000074'
export const ROLE_SALES_REP_CODE = 'sales_rep'

/** P0 预置业务角色：订单跟单 */
export const ROLE_MERCHANDISER_ID = '00000000-0000-4000-8000-000000000075'
export const ROLE_MERCHANDISER_CODE = 'merchandiser'

/** P0 预置业务角色：财务 */
export const ROLE_FINANCE_ID = '00000000-0000-4000-8000-000000000076'
export const ROLE_FINANCE_CODE = 'finance'

/** 全部内置角色编码集合（禁止创建同名角色、禁止修改编码与物理/逻辑删除） */
export const BUILTIN_ROLE_CODES: readonly string[] = [
  SUPER_ADMIN_ROLE_CODE,
  ROLE_BOSS_CODE,
  ROLE_SITE_OPS_CODE,
  ROLE_SALES_MANAGER_CODE,
  ROLE_SALES_REP_CODE,
  ROLE_MERCHANDISER_CODE,
  ROLE_FINANCE_CODE,
]

/** 全部内置角色固定 ID 集合 */
export const BUILTIN_ROLE_IDS: readonly string[] = [
  SUPER_ADMIN_ROLE_ID,
  ROLE_BOSS_ID,
  ROLE_SITE_OPS_ID,
  ROLE_SALES_MANAGER_ID,
  ROLE_SALES_REP_ID,
  ROLE_MERCHANDISER_ID,
  ROLE_FINANCE_ID,
]

// ===== 批次五种子数据 id（SystemExtensionSeed 迁移静态写入，与代码约定同源） =====

/** 根部门 id（种子：n-1 科技有限公司，parent 为 null） */
export const DEPT_ROOT_ID = '00000000-0000-4000-8000-000000000011'

/** 研发部 id（种子：挂根部门下） */
export const DEPT_DEV_ID = '00000000-0000-4000-8000-000000000012'

/** 岗位：董事长（ceo）id */
export const POST_CEO_ID = '00000000-0000-4000-8000-000000000021'

/** 岗位：研发工程师（se）id */
export const POST_SE_ID = '00000000-0000-4000-8000-000000000022'

/** 岗位：人力资源（hr）id */
export const POST_HR_ID = '00000000-0000-4000-8000-000000000023'

/** 字典类型：通用状态（common_status）id */
export const DICT_TYPE_STATUS_ID = '00000000-0000-4000-8000-000000000031'

/** 字典数据：启用（value 'true'）id */
export const DICT_DATA_ENABLE_ID = '00000000-0000-4000-8000-000000000032'

/** 字典数据：停用（value 'false'）id */
export const DICT_DATA_DISABLE_ID = '00000000-0000-4000-8000-000000000033'

/** 参数：新建用户初始口令 id */
export const CONFIG_INIT_PASSWORD_ID = '00000000-0000-4000-8000-000000000041'

// ===== 业务常量 =====

/** BCrypt cost 因子（$2a$10$）：用户域建号与个人中心改密共用，兼顾安全与登录耗时 */
export const BCRYPT_COST = 10

/** 参数键：新建用户初始口令（UserService 三级兜底链的第一级，缺省时回退 env 再回退硬编码） */
export const CONFIG_KEY_USER_INIT_PASSWORD = 'system.user.init-password'

/** 登录日志类型：10 登录 / 20 登出（对应 system_login_log.log_type） */
export const LOGIN_LOG_TYPE_LOGIN = 10
export const LOGIN_LOG_TYPE_LOGOUT = 20
