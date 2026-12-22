FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:26-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

FROM node:26-slim
# Relie l'image à son dépôt privé, dont elle reprend les droits.
LABEL org.opencontainers.image.source=https://github.com/Fleax1/genealogie
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data BACKUP_DIR=/backups
# Un volume monté ici reprend ce propriétaire à sa création.
RUN mkdir /data /backups && chown node:node /data /backups
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY core ./core
COPY server ./server
COPY --from=build /app/dist ./dist
# En dernier : la version change à chaque commit et ne doit pas refaire les étapes d'avant.
ARG APP_VERSION=
ENV APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/main.ts"]
