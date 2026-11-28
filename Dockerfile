# Works on Railway, Fly.io, a VPS, or any Docker host. Run as a single instance.

# 1) Build the React/Vite frontend
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY frontend frontend
RUN npm run build

# 2) Run the Node backend, serving the built frontend
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev -w backend --include-workspace-root=false
COPY backend backend
COPY --from=build /app/frontend/dist frontend/dist
EXPOSE 3000
CMD ["node", "backend/src/server.js"]
