FROM node:22-alpine

ENV HUSKY=0

RUN apk add --no-cache openssl

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.18.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY guest/package.json ./guest/
COPY staff/package.json ./staff/

RUN pnpm install --filter @srms/backend... --frozen-lockfile

COPY backend ./backend

WORKDIR /app/backend
RUN pnpm prisma:generate

EXPOSE 4000

CMD ["pnpm", "dev"]
