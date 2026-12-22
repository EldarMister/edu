# Сервер ordo + (приложение гостей): backend/src/ordo.main.ts и страницы политики. Собирается из корня репозитория.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
COPY backend/prisma ./prisma
RUN npm ci
COPY backend/ ./
RUN npm run build
COPY frontend/public/ordo ./pages
ENV NODE_ENV=production MALLOC_ARENA_MAX=2
USER node
CMD ["node", "--max-old-space-size=256", "dist/src/ordo.main.js"]
