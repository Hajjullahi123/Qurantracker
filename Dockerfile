# syntax=docker/dockerfile:1
ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-slim AS build
RUN apt-get update -qq && apt-get install --no-install-recommends -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Build-time values the browser app needs (the web address and the name shown on screen)
ARG VITE_PLATFORM_DOMAIN=hirzulamani.com
ARG VITE_PRODUCT_NAME="Hirzul Amani"
ENV VITE_PLATFORM_DOMAIN=$VITE_PLATFORM_DOMAIN VITE_PRODUCT_NAME=$VITE_PRODUCT_NAME

COPY client/package.json client/package-lock.json client/
RUN npm ci --prefix client
COPY server/package.json server/package-lock.json server/
# Chromium is not needed on the server: skip its download
ENV PUPPETEER_SKIP_DOWNLOAD=true
RUN npm ci --prefix server
COPY . .
RUN npm run build --prefix client && ./server/node_modules/.bin/prisma generate --schema=server/prisma/schema.prisma \
 && rm -rf client/node_modules /root/.npm /root/.cache

FROM node:${NODE_VERSION}-slim
RUN apt-get update -qq && apt-get install --no-install-recommends -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
EXPOSE 3000
# New tables and columns are applied at start. A failed push is logged and the server still starts.
CMD ["sh", "-c", "./server/node_modules/.bin/prisma db push --schema=server/prisma/schema.prisma --skip-generate 2>&1 || echo '[Startup] prisma db push failed, continuing...'; cd server && node --max-old-space-size=480 index.js"]
