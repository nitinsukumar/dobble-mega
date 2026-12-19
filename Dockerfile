# Build the web app
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx vite build && npx vite build -c vite.site.config.ts

# Run: Node 22 runs the TypeScript server directly, no compile step
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787 HOST=0.0.0.0 DB_FILE=/data/glint.db BASE_PATH=/glint
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-site ./dist-site
COPY server ./server
COPY shared ./shared
COPY bellwether-kit/puzzles ./bellwether-kit/puzzles
COPY lastcall-kit/content ./lastcall-kit/content
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8787/glint/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
