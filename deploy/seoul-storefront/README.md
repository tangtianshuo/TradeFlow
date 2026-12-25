# 首尔海外站群边缘节点部署指南（上海主服 + 首尔边缘）

本目录用于在**首尔服务器**独立运行 TradeFlow 的无状态独立站渲染层（Nuxt SSR + Nginx 边缘缓存网关），上海服务器继续承载 TradeFlow 管理后台、NestJS API、PostgreSQL 数据库与邮件 Worker。

## 1. 上海服务器侧配置（回源白名单）

在上海服务器的全局 Nginx 中，为 `SHANGHAI_API_HOST`（如 `tf-api.example.com`）放行首尔服务器公网 IP 访问 `/api/public/`：

```nginx
location ^~ /api/public/ {
    allow <首尔服务器公网IP>;
    deny all;

    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $http_x_forwarded_host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

> 若上海与首尔之间配置了 WireGuard 内网隧道（如 `10.10.0.1`），则可直接将 `SHANGHAI_API_ORIGIN=http://10.10.0.1:8080`，无需在公网暴露回源口。

## 2. 首尔服务器启动

```bash
cd deploy/seoul-storefront
cp .env.example .env
# 编辑 .env，填入 SHANGHAI_API_ORIGIN 与 SHANGHAI_API_HOST
docker compose up -d
```

## 3. 域名解析（推荐套 Cloudflare）

- `poenyhome.com` / `www.poenyhome.com` → Cloudflare（开启橙云代理 + SSL Full/Strict）→ 首尔服务器 IP
- `safetybackpack.com` / `www.safetybackpack.com` → 同上，共用同一套首尔容器，无需增开端口
- 强烈建议在上海 TradeFlow 配置 `STORAGE_DRIVER=s3` 对接 **Cloudflare R2**，公开商品图与 PDF 经全球 CDN 直出，零跨境带宽消耗。

## 4. 验证边缘缓存与回源

```bash
# 验证 Poenyhome 首页渲染与边缘缓存命中（第二次请求 X-Edge-Cache 应为 HIT）
curl -I -H "Host: poenyhome.com" http://127.0.0.1/en
curl -I -H "Host: poenyhome.com" http://127.0.0.1/en

# 验证后台路径被彻底拦截（应返回 404）
curl -I -H "Host: poenyhome.com" http://127.0.0.1/admin
```
