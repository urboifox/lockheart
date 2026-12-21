# Build context: repository root (see docker-compose.yml).
FROM node:24-bookworm-slim AS build
WORKDIR /repo
RUN npm install -g pnpm@12.29.0
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
# Only install what the server needs (skips the whole React Native toolchain).
RUN pnpm install --frozen-lockfile --filter @lockheart/server...
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN pnpm --filter @lockheart/server build \
 && pnpm deploy --filter @lockheart/server --prod --legacy /out

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/migrations ./migrations
COPY --from=build /repo/apps/server/public ./public
RUN mkdir -p /data/images && chown -R node:node /data
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
