# Multi-stage production Dockerfile for @srms/guest (build context: repo root)
FROM node:22-alpine AS builder

ENV HUSKY=0
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.18.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY guest/package.json ./guest/
COPY staff/package.json ./staff/

RUN pnpm install --filter @srms/guest... --frozen-lockfile

COPY guest ./guest

ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ARG NEXT_PUBLIC_WS_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL

WORKDIR /app/guest
RUN pnpm build

FROM node:22-alpine AS runner

ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.18.0 --activate

COPY --from=builder /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/guest/package.json ./guest/package.json
COPY --from=builder /app/guest/node_modules ./guest/node_modules
COPY --from=builder /app/guest/.next ./guest/.next
COPY --from=builder /app/guest/public ./guest/public
COPY --from=builder /app/guest/next.config.ts ./guest/next.config.ts

WORKDIR /app/guest
EXPOSE 3000

CMD ["pnpm", "start"]

