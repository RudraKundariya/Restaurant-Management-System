# Multi-stage production Dockerfile for @srms/staff (build context: repo root)
FROM node:22-alpine AS builder

ENV HUSKY=0
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.18.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY guest/package.json ./guest/
COPY staff/package.json ./staff/

RUN pnpm install --filter @srms/staff... --frozen-lockfile

COPY staff ./staff

ARG VITE_API_URL=http://localhost:4000/api/v1
ARG VITE_WS_URL=http://localhost:4000
ARG VITE_GUEST_URL=http://localhost:3000
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
ENV VITE_GUEST_URL=$VITE_GUEST_URL

WORKDIR /app/staff
RUN pnpm build

FROM nginx:1.27-alpine AS runner

COPY staff/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/staff/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

