FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY scripts ./scripts
RUN npm ci || npm install

COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server

EXPOSE 8080
CMD ["node", "server/index.mjs"]
