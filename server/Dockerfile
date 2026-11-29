FROM node:24-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json ./
COPY src/ ./src/
RUN npm run build

FROM node:24-alpine

ENV NODE_ENV=production
ENV PORT=3000

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
# Le catalogue (titres, années, corrections manuelles, liens Apple) vient du dépôt. Extraits et
# pochettes sont lus chez Apple par les navigateurs ; le serveur en vérifie les liens chaque jour.
COPY data/catalog.json ./data/catalog.json

# La base SQLite (comptes, statistiques, scores) vit hors de l'image, dans un volume monté sur /app/db.
ENV FLASHBACK_DB=/app/db/flashback.db
RUN mkdir -p /app/db && chown node:node /app/db
VOLUME /app/db

USER node
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/index.js"]
