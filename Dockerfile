FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx vite build --config vite.vps.config.ts

FROM node:24-alpine AS api-dependencies
WORKDIR /api
COPY deployment/api/package.json deployment/api/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-alpine AS runtime
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/mouselab.sqlite SEED_PUBLIC_CATALOG=1
WORKDIR /app
COPY --from=build /app/dist-vps ./dist-vps
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/lib/protocol-capture.mjs ./lib/protocol-capture.mjs
COPY --from=build /app/drizzle ./drizzle
COPY --from=api-dependencies /api/node_modules ./node_modules
COPY --from=build /app/data/upstream/openmouse-catalog.json ./data/upstream/openmouse-catalog.json
COPY --from=build /app/data/upstream/vendor-catalog.json ./data/upstream/vendor-catalog.json
COPY --from=build /app/package.json ./package.json
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health',{headers:process.env.ORIGIN_SHARED_SECRET?{'x-mouselab-origin-token':process.env.ORIGIN_SHARED_SECRET}:{}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server/vps.mjs"]
