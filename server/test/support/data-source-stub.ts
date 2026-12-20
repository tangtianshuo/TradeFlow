/**
 * 数据库连接桩：e2e 测试默认不依赖真实 PostgreSQL。
 * 需要验证真实数据库链路时，在 server/.env 中配置独立部署的数据库连接，
 * 再移除 overrideProvider 并编写专门用例。
 *
 * entityMetadatas / getRepository / queryRunner：@nestjs/typeorm forFeature 在模块装配期
 * 经 DataSource 解析实体元数据并创建 Repository（批次四 system 模块起被触达），
 * 桩只需让装配通过——用例如需触库行为，应 overrideProvider(getRepositoryToken(Entity))。
 */
export const dataSourceStub = {
  isInitialized: true,
  initialize: () => Promise.resolve(),
  destroy: () => Promise.resolve(),
  query: () => Promise.resolve([]),
  entityMetadatas: [] as unknown[],
  options: { type: 'postgres' },
  getRepository: () => ({}),
}

/**
 * 带事务的 DataSource 桩：transaction 回调经 getRepository(实体类) 返回注册的仓储 mock，
 * 供「服务内事务写读」链路的 e2e 使用（如站点范围授权）。未注册的实体抛错，防止静默空实现。
 */
export function createDataSourceStub(
  transactionRepos: Map<abstract new (...args: never[]) => unknown, object>,
): typeof dataSourceStub & {
  transaction: (cb: (manager: { query: typeof dataSourceStub.query, getRepository: (target: unknown) => object }) => Promise<unknown>) => Promise<unknown>
} {
  return {
    ...dataSourceStub,
    transaction: async (cb: (manager: { query: typeof dataSourceStub.query, getRepository: (target: unknown) => object }) => Promise<unknown>) =>
      cb({
        query: dataSourceStub.query,
        getRepository: (target: unknown) => {
          const repo = transactionRepos.get(target as abstract new (...args: never[]) => unknown)
          if (!repo) {
            throw new Error(`事务桩未注册该实体的仓储：${String((target as { name?: string })?.name ?? target)}`)
          }
          return repo
        },
      }),
  }
}
