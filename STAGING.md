# SRMS Staging Deploy & Week 2 QA Guide (Day 14)

Everything built across Weeks 1–2 (Days 1–13) runs end-to-end up to the live shared cart. Use this guide to deploy your first staging environment and verify the guest flow on a real low-end Android phone.

## 1. Required Secrets & Environment Variables

Generate 3 strong secrets (32+ bytes each):

```bash
node -e "const c=require('crypto'); for (const k of ['JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','GUEST_SESSION_SECRET']) console.log(k+'='+c.randomBytes(32).toString('hex'))"
```

Create `.env.staging` (do **not** commit it to Git):

```env
POSTGRES_USER=srms
POSTGRES_PASSWORD=replace-with-strong-db-password
POSTGRES_DB=srms_staging

JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
GUEST_SESSION_SECRET=...

# Replace with your staging domains (or VM IP during initial smoke test)
GUEST_APP_URL=https://menu-staging.yourdomain.com
CORS_ORIGINS=https://menu-staging.yourdomain.com,https://admin-staging.yourdomain.com

NEXT_PUBLIC_API_URL=https://api-staging.yourdomain.com/api/v1
NEXT_PUBLIC_WS_URL=https://api-staging.yourdomain.com

VITE_API_URL=https://api-staging.yourdomain.com/api/v1
VITE_WS_URL=https://api-staging.yourdomain.com
```

## 2. Option A — Cloud VM with Docker Compose

Recommended: small Ubuntu VM in an India region (Mumbai / Bengaluru) with Docker + Compose + Caddy (automatic HTTPS).

```bash
git clone https://github.com/RudraKundariya/Restaurant-Management-System.git
cd Restaurant-Management-System

# Upload or create .env.staging, then launch:
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d --build

# Seed demo restaurant ONCE (Owner, Manager, Waiter, Kitchen, Cleaner, 2 floors, 15 tables, starter menu):
docker compose --env-file .env.staging -f docker-compose.staging.yml exec backend pnpm prisma:seed

# Verify API & DB readiness:
curl https://api-staging.yourdomain.com/api/v1/health/ready
```

Note: `backend/Dockerfile.prod` automatically runs `prisma migrate deploy` before starting `node dist/main`.

## 3. Option B — Render / Railway

Deploy 5 services from the repo root:

| Service           | Build / Dockerfile        | Health check           | Notes                                                                                      |
| ----------------- | ------------------------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| **PostgreSQL 15** | Managed DB                | built-in               | Copy `DATABASE_URL`                                                                        |
| **Redis 7**       | Managed Redis             | built-in               | Copy `REDIS_URL`                                                                           |
| **backend**       | `backend/Dockerfile.prod` | `/api/v1/health/ready` | Port `4000`, attach persistent disk at `/app/backend/uploads`, run `pnpm prisma:seed` once |
| **guest**         | `guest/Dockerfile`        | `/`                    | Port `3000`, set `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `INTERNAL_API_URL`           |
| **staff**         | `staff/Dockerfile`        | `/`                    | Port `80`, pass `VITE_API_URL`, `VITE_WS_URL`, `VITE_GUEST_URL` as build args              |

## 4. Week 2 Done-When & Low-End Android Checklist

Test on a real low-end Android phone (Chrome, 3G/slow 4G throttle or Wi-Fi):

- [ ] **Admin setup**: Log into Staff (`owner@spicegarden.in`) → confirm Dashboard, Menu & pricing (drag category reorder, upload dish image, toggle sold out), and Live floor (drag/resize table, Save layout, hard-refresh confirms exact reload).
- [ ] **QR generation**: Open **QR Sheet (PDF)** → print or display a table QR card pointing to your staging Guest URL (or `http://<PC-LAN-IP>:3000` on local Wi-Fi).
- [ ] **QR scan & Welcome**: Scan with the Android camera app → confirm `/t/{token}` opens fast, shows the right restaurant & big table label, floor, and guest count selector (`1–4`, `5+`).
- [ ] **Menu & item detail**: Tap **Continue** → verify sticky category tabs track scroll smoothly, search & **Veg** toggle filter immediately, dish photos load cleanly, **Item Detail** validates required modifier groups (e.g. Spice level on Paneer Tikka), and floating cart bar shows live count & `₹` subtotal.
- [ ] **Shared cart & reconnect**: Open the **same** `/t/{token}` link on a second phone (or desktop incognito) → confirm both show green **Live** pill, additions/qty edits sync instantly with `Added by Guest XXX`, then toggle **Airplane Mode** off/on on phone 1 and confirm it reconnects and fetches a fresh snapshot with zero lost items.
- [ ] **QR rotation**: As Owner in Staff, rotate the table QR → confirm old `/t/{old-token}` shows **This QR code is no longer valid** and old sessions get prompted to re-scan.
- [ ] **RBAC check**: Confirm Manager/Waiter cannot access Owner-only layout edit or QR rotation.
