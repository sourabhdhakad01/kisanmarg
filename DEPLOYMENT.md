# KisanSathi Deployment Guide (Vercel + Render + Neon)

This guide explains how to deploy KisanSathi online with **zero `localhost` dependencies**.

> **Before choosing providers:** Always verify current free-tier limits on Neon, Render, and Vercel, as cloud providers occasionally update free-tier quotas (e.g., Render free web services spin down after 15 minutes of inactivity and take ~30–50 seconds to wake up on the first request).

---

## Step 1: Push Project to a Private GitHub Repository

Ensure `.gitignore` is in place and `.env` is **never** staged:
```powershell
cd d:\project
git status
git add .
git commit -m "feat: complete KisanSathi MVP"
```
Create a **Private** repository on GitHub (do not initialize with README), then link and push:
```powershell
git remote add origin https://github.com/YOUR_USERNAME/kisansathi.git
git branch -M main
git push -u origin main
```

---

## Step 2: Provision Managed PostgreSQL on Neon (Database)

1. Sign in to [Neon](https://neon.tech) and create a new project (`kisansathi`).
2. Copy the **Connection String** (`postgresql://user:password@ep-xxx.neon.tech/neondb?sslmode=require`).

---

## Step 3: Deploy Backend on Render

1. Sign in to [Render](https://render.com) → **New +** → **Web Service** → connect your private `kisansathi` GitHub repo.
2. Configure:
   - **Root Directory:** `backend`
   - **Build Command:** `npm install && npx prisma generate && npx prisma migrate deploy`
   - **Start Command:** `npm start`
3. Add **Environment Variables** in Render:
   - `NODE_ENV` = `production`
   - `PORT` = `5000` (or leave Render's default)
   - `DATABASE_URL` = *(paste your Neon connection string)*
   - `JWT_SECRET` = *(a strong 32+ character random string)*
   - `JWT_EXPIRES_IN` = `7d`
   - `FRONTEND_URL` = *(your Vercel URL once created, e.g. `https://kisansathi.vercel.app`)*
4. Deploy and test `https://your-render-url.onrender.com/api/health`.
5. Run demo seed once via Render Shell (or locally pointing `DATABASE_URL` to Neon):
   ```bash
   npm run seed
   ```

---

## Step 4: Deploy Frontend on Vercel

1. Sign in to [Vercel](https://vercel.com) → **Add New Project** → import `kisansathi`.
2. Configure:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variable**:
   - `VITE_API_URL` = `https://your-render-url.onrender.com/api`
4. Deploy! Copy your final Vercel URL (e.g. `https://kisansathi.vercel.app`) and paste it into `FRONTEND_URL` on Render so CORS allows your live frontend.
5. Note for React Router on Vercel: add `frontend/vercel.json` with SPA rewrite (`/* -> /index.html`) — already included in this repo!
