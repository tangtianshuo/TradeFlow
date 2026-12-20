# AI 代码沙箱 sidecar：node 运行时 + bubblewrap（纵深沙箱）+ 极薄执行服务
# 构建参数与主镜像同源（国内构建机传 --build-arg ALPINE_MIRROR=https://mirrors.tuna.tsinghua.edu.cn/alpine 提速）
FROM node:22-alpine

ARG ALPINE_MIRROR=
RUN if [ -n "$ALPINE_MIRROR" ]; then \
      sed -i "s|https://dl-cdn.alpinelinux.org/alpine|$ALPINE_MIRROR|g" /etc/apk/repositories; \
    fi \
  # bash：模型生成脚本以 bash 方言为主（alpine 默认仅有 busybox sh）
  && apk add --no-cache bubblewrap bash

WORKDIR /app
COPY dispatcher.js ./

# 非 root 运行（node 用户为官方镜像内置）
USER node

ENV PORT=3081
# AI_SANDBOX_TOKEN 由 compose environment 注入，镜像内不落任何密钥
EXPOSE 3081

CMD ["node", "dispatcher.js"]
