# API image, built from the opti-api folder (Dokku: builder:set opti-api build-dir opti-api):
#   docker build -t opti-api opti-api
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Migrations are read at runtime (src/db/migrate.ts resolves ../../migrations).
COPY migrations ./migrations
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
