# La Gardienne — image de production (serveur coop + page du jeu).
# 1) build : dépendances complètes, tests, page tout-en-un (dist/index.html)
# 2) exécution : Node + ws seulement, utilisateur non-root (~30 Mo de RAM au repos)

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm test && npm run build

FROM node:22-alpine
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
# le serveur n'a besoin que de la simulation (src/sim) et de la page construite
COPY server ./server
COPY src/sim ./src/sim
COPY --from=build /app/dist/index.html ./dist/index.html
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "--max-old-space-size=256", "server/server.js"]
