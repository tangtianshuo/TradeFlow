# n-1 前后端单镜像打包：设计见 docs/指南/Docker打包与部署指南.md

# ---------- 构建阶段：安装依赖并编译前后端 ----------
FROM node:22-alpine AS build
WORKDIR /app

# npm 注册源可经构建参数覆盖（国内构建机传 --build-arg NPM_REGISTRY=https://registry.npmmirror.com 提速；
# pnpm install 沿用同配置）
ARG NPM_REGISTRY=https://registry.npmjs.org
# Alpine apk 源可经构建参数覆盖（国内构建机直连官方源不稳时传 https://mirrors.tuna.tsinghua.edu.cn/alpine）；
# 空值 = 保持官方源不替换
ARG ALPINE_MIRROR=
RUN if [ -n "$ALPINE_MIRROR" ]; then \
      sed -i "s|https://dl-cdn.alpinelinux.org/alpine|$ALPINE_MIRROR|g" /etc/apk/repositories; \
    fi \
  && npm config set registry "$NPM_REGISTRY" \
  # pnpm 与开发环境对齐（pnpm 11 的 lockfile 须同代 pnpm 消费）；git 供 root 的 lefthook prepare 使用
  && npm install -g pnpm@11.6.0 && apk add --no-cache git

# 先拷包清单再安装，命中层缓存
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
COPY storefront/package.json storefront/package.json
COPY e2e/package.json e2e/package.json

# 构建上下文无 .git（.dockerignore 排除）：初始化空仓库让 root 的 lefthook prepare 正常执行
RUN git init -q .

RUN pnpm install --frozen-lockfile --filter server --filter web --filter storefront

# 拷贝源码并构建
COPY . .

# 前端构建：VITE_SIGN_SECRET 经构建参数注入（Vite 规则：进程环境变量优先于 .env 文件）
ARG VITE_SIGN_SECRET=
RUN VITE_SIGN_SECRET="${VITE_SIGN_SECRET:-prod-sign-secret-change-me}" pnpm --filter web run build

# 独立站 SSR 构建（Nuxt nitro 自包含输出 storefront/.output）
RUN pnpm --filter storefront run build

# 后端构建（nest build → dist，含 API 入口 dist/main.js、Worker 入口 dist/worker/main.js 与迁移数据源 dist/data-source.js）
RUN pnpm --filter server run build

# ---------- 生产依赖阶段：仅安装 server 生产依赖 ----------
FROM node:22-alpine AS prod-deps
WORKDIR /app

ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm config set registry "$NPM_REGISTRY" && npm install -g pnpm@11.6.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
COPY storefront/package.json storefront/package.json
COPY e2e/package.json e2e/package.json

# workspace 清单须与 lockfile 的 importers 集合一致（storefront 包含其中），仅安装 server 生产依赖
RUN pnpm install --frozen-lockfile --prod --filter server --ignore-scripts

# ---------- 运行时镜像：node + nginx 单镜像 ----------
FROM node:22-alpine

# apk 换阿里云镜像源（dl-cdn 在国内网络环境可达性差）
RUN sed -i 's#https://dl-cdn.alpinelinux.org/alpine#https://mirrors.aliyun.com/alpine#g' /etc/apk/repositories \
  && apk add --no-cache nginx

# pnpm workspace 依赖布局：server/node_modules 符号链接指向根 node_modules/.pnpm，须整体拷贝
COPY --from=prod-deps /app /app
COPY --from=build /app/server/dist /app/server/dist
COPY --from=build /app/web/dist /usr/share/nginx/html
# 独立站 SSR 自包含输出（nitro 打包含运行时依赖，无需 workspace node_modules）
COPY --from=build /app/storefront/.output /app/storefront/.output

# 覆盖 alpine nginx 默认站点（http.d/default.conf 原为 404 兜底）
COPY docker/nginx.conf /etc/nginx/http.d/default.conf
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

WORKDIR /app/server
EXPOSE 80
ENTRYPOINT ["/entrypoint.sh"]
