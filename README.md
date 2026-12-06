# Smart Restaurant Management System (SRMS)

Monorepo for the Smart Restaurant Management System, built following the 50-Day Website Build Plan (`SRMS-12`) and v1.1 specifications (`SRMS-00` to `SRMS-11`).

## Workspace Structure

- `backend/` — NestJS + TypeScript REST API & Socket.IO server (`http://localhost:4000/api/v1`)
- `guest/` — Next.js (React) PWA + Tailwind CSS for guest QR ordering (`http://localhost:3000`)
- `staff/` — React + Vite + Tailwind CSS monochrome console for Staff & Admin (`http://localhost:5173`)
- `docker-compose.yml` — PostgreSQL 15, Redis 7, and Backend API containers

## Prerequisites

- Node.js >= 20
- pnpm >= 9
- Docker Desktop (for PostgreSQL 15 & Redis)

## Getting Started

1. Copy `.env.example` to `.env` and adjust any secrets if needed:

   ```bash
   cp .env.example .env
   ```

2. Install dependencies across all workspaces:

   ```bash
   pnpm install
   ```

3. Start PostgreSQL, Redis, and the Backend API with Docker Compose:

   ```bash
   docker compose up -d
   ```

4. Run all three apps locally in development mode:

   ```bash
   pnpm dev
   ```

## Useful Commands

- `pnpm dev` — Run `backend`, `guest`, and `staff` concurrently
- `pnpm build` — Build all three workspaces
- `pnpm lint` — Run ESLint across all workspaces
- `pnpm format` — Format all files with Prettier
