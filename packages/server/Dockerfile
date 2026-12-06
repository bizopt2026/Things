# Build from the repository root: docker build -f packages/server/Dockerfile -t todo-server .
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/server packages/server
COPY packages/web/dist packages/web/dist
RUN npm ci --omit=dev --workspace @todo/server --include-workspace-root=false
ENV DATA_DIR=/data WEB_DIR=/app/packages/web/dist PORT=8787 NODE_ENV=production
VOLUME /data
EXPOSE 8787
CMD ["node", "--import", "tsx", "packages/server/src/main.ts"]
