FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg ca-certificates fonts-liberation fonts-dejavu-core \
    libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
    libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 \
    libpango-1.0-0 libcairo2 libx11-6 libxcb1 libxext6 libexpat1 libdbus-1-3 \
    libglib2.0-0 libnspr4 libxss1 libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN chown node:node /app
USER node

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
# The CLI package is not installed, so call the renderer API; this bakes Chrome into the image.
RUN node -e "import('@remotion/renderer').then(m => m.ensureBrowser())"

COPY --chown=node:node . .

ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
