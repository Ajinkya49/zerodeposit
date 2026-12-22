# Next.js + Python FastAPI + Supabase + Clerk Architecture Guide

This repository contains the **Next.js App Router + Clerk (`apps/web/`)** frontend and **Python FastAPI + Supabase PostgreSQL (`services/backend_fastapi/`)** backend ready to run locally or deploy on Vercel / Cloud Run, alongside the existing single-container Node/Vite preview.

---

## 1. Apply Supabase SQL Schema & Seed Data

In your **Supabase Dashboard → SQL Editor**, run the files in order:
1. `supabase/migrations/001_phase2_schema.sql`
2. `supabase/migrations/002_rls_policies.sql`
3. `supabase/migrations/003_phase3_eligibility.sql`
4. `supabase/migrations/004_waitlist_leads.sql`
5. `supabase/seed.sql` (optional seeded personas, properties, and leases)

> **Important for IPv4 / Vercel / Cloud Run:** In Supabase → **Connect**, copy the **Transaction Pooler** connection string (port `6543`, `aws-0-...pooler.supabase.com`) rather than the direct `db.*.supabase.co:5432` host (which is IPv6-only).

---

## 2. Run Locally (Two Terminals)

### Terminal 1 — Python + FastAPI + Supabase (`:8000`)
```bash
cd services/backend_fastapi
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # Fill DATABASE_URL, CLERK_SECRET_KEY, SUPABASE_JWT_SECRET
uvicorn app.main:app --reload --port 8000
```

Run FastAPI unit tests:
```bash
pytest
```

### Terminal 2 — Next.js + Clerk (`:3000`)
```bash
cd apps/web
npm install
cp .env.example .env.local  # Fill NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY
npm run dev
```

Next.js automatically proxies `/api/*` requests to `FASTAPI_BACKEND_URL` (`http://127.0.0.1:8000` by default) via `apps/web/next.config.ts`.

---

## 3. Deploying to Production (Vercel + FastAPI)

- **Backend (`services/backend_fastapi`):** Deploy to **Google Cloud Run**, **Render**, **Railway**, or as a Vercel Python service (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`), setting:
  - `DATABASE_URL` (Supabase Supavisor Pooler URI)
  - `CLERK_SECRET_KEY`
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
  - `SUPABASE_JWT_SECRET`
  - `ALLOWED_ORIGINS` (your production Next.js URL)
- **Frontend (`apps/web`):** On Vercel, set **Root Directory** to `apps/web`, Framework Preset to **Next.js**, and configure:
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
  - `CLERK_SECRET_KEY`
  - `FASTAPI_BACKEND_URL` (your deployed FastAPI base URL)
- **Clerk Dashboard:** Add your Vercel domain and `/sso-callback` redirect URL under **Configure → Redirect URLs**.
