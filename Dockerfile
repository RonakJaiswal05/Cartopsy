# One container: the server, its database file and the browser that reads shops.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-core ca-certificates && rm -rf /var/lib/apt/lists/*
ENV CHROME_PATH=/usr/bin/chromium NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
COPY vendor ./vendor
# The server runs its TypeScript directly, so the development packages stay.
RUN npm ci --include=dev
COPY . .
RUN npm run build
# Keep /data on a disk that survives restarts: it holds the database and the screenshots.
VOLUME /data
EXPOSE 8080
# Starts as root only to hand the disk to the unprivileged user, then drops to it.
CMD ["sh", "-c", "mkdir -p /data && chown -R node:node /data && exec runuser -u node -- node --import tsx src/server/index.ts"]
