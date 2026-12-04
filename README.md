# KisanMarg – Agricultural Procurement Management and Smart Queue System

**KisanMarg** is an Agricultural Procurement Management and Smart Queue System demonstrating capacity-aware slot booking, live queue management, rolling-average ETA calculation, bottleneck detection, 5-stage procurement tracking, bilingual English/Hindi UI, and live disruption simulations for agricultural procurement centres.

> **Important Academic Disclosure:**  
> KisanMarg is a standalone academic MVP using local PostgreSQL and simulated procurement events. It is not connected to official government procurement APIs or paid SMS/OTP services.  
> - Phone numbers are used as login IDs and are **NOT verified via OTP or SMS**.  
> - Simulated payments and disruption events are clearly labeled as demo simulations. SMS/WhatsApp/IVR and Government API integration are documented as **Future Scope**.

---

## Technology Stack

- **Frontend:** React.js (Vite, JavaScript), Tailwind CSS, React Router, Axios, Lucide React
- **Backend:** Node.js, Express.js, REST APIs, JWT (`jsonwebtoken`), `bcryptjs`, Zod validation, `express-rate-limit`
- **Database:** PostgreSQL + Prisma ORM

---

## Folder Structure

```text
kisansathi/
├── .gitignore
├── README.md
├── DEPLOYMENT.md
├── backend/
│   ├── .env.example
│   ├── prisma/
│   │   ├── schema.prisma      # 12 normalized PostgreSQL tables
│   │   ├── seedService.js     # Safe demo seed & reset logic (isDemo=true)
│   │   └── seed.js            # CLI runner for demo data
│   ├── src/
│   │   ├── app.js             # Express setup, CORS, rate limiting, routes
│   │   ├── server.js          # Server entrypoint
│   │   ├── config/            # Environment & Prisma client
│   │   ├── middleware/        # JWT auth, role guard, Zod validation, error handler
│   │   ├── routes/            # REST endpoints
│   │   ├── controllers/       # Auth, Centres, Bookings, Operator, Simulation, Notifications, Admin
│   │   ├── services/          # Capacity/Bottleneck, ETA Engine, Slot Generator, Notifications
│   │   └── utils/             # Date/time helpers, Audit logger
│   └── tests/                 # Unit tests for ETA, Capacity & Validation engines
└── frontend/
    ├── .env.example
    └── src/
        ├── api/client.js      # Axios client with automatic JWT header
        ├── context/           # AuthContext
        ├── components/        # Navbar, ProtectedRoute, StageTracker, NotificationPanel
        └── pages/             # Login, Register, Farmer, Operator, Admin Dashboards
```

---

## Local Setup Guide (Windows)

> **Windows PowerShell Note:** If PowerShell blocks `npm` scripts with an Execution Policy error, use **`npm.cmd`** and **`npx.cmd`** (or run commands in Command Prompt `cmd`).

### 1. Create the PostgreSQL Database
Open **pgAdmin 4** (or `psql`) and create an empty database named **`kisansathi`**.

### 2. Configure Backend Environment
In `d:\project\backend`:
1. Copy `.env.example` to `.env`:
   ```powershell
   copy .env.example .env
   ```
2. Edit `backend\.env` and replace `YOUR_POSTGRES_PASSWORD` with your PostgreSQL password, and set a strong `JWT_SECRET`.

### 3. Run Database Migration & Seed Demo Data
Inside `d:\project\backend`:
```powershell
npm.cmd install
npx.cmd prisma migrate dev --name init
npm.cmd run seed
```

### 4. Start the Backend Server
Inside `d:\project\backend`:
```powershell
npm.cmd run dev
```
Backend runs on `http://localhost:5000`. Verify health at `http://localhost:5000/api/health`.

### 5. Configure & Start the Frontend
In a **second terminal** inside `d:\project\frontend`:
```powershell
copy .env.example .env
npm.cmd install
npm.cmd run dev
```
Open **`http://localhost:5173`** in your browser!

---

## Demo Login Credentials

All demo accounts are isolated with `isDemo = true` and can be safely reset from the Admin Dashboard without touching newly registered real farmers.

| Role | Phone Number | Password | Notes |
| :--- | :--- | :--- | :--- |
| **Farmer** | `9800000001` | `Farmer@123` | Ramesh Patel (Token `T-005` waiting at Indore) |
| **Farmer** | `9800000002` | `Farmer@123` | Sunita Verma (Token `T-006` waiting at Indore) |
| **Operator (Indore)** | `9000000002` | `Operator@123` | Assigned to `Indore Krishi Mandi (Demo)` |
| **Operator (Sehore)** | `9000000003` | `Operator@123` | Assigned to `Sehore Procurement Hub (Demo)` |
| **Operator (Bhopal)** | `9000000004` | `Operator@123` | Assigned to `Bhopal Procurement Hub (Demo)` |
| **Administrator** | `9000000001` | `Admin@123` | Full system statistics, centres, users & audit logs |

---

## Running Backend Unit Tests

Inside `d:\project\backend`:
```powershell
npm.cmd test
```

---

## College Viva / Faculty Demonstration Script (2 Browser Sessions)

Use **Window 1 (Normal Browser)** for Farmer and **Window 2 (Incognito/Private Browser)** for Operator/Admin:

1. **Farmer Registration & Login:** In Window 1, register a new farmer (point out the no-OTP disclosure) or log in as Ramesh (`9800000001`).
2. **Select Centre & Book Slot:** Select *Indore Krishi Mandi (Demo)*, pick Today, select an available time slot, and click **Confirm Slot Booking**.
3. **Token & Live ETA:** Show the newly generated unique token (e.g. `T-007`), `Now Serving`, `Farmers Ahead`, `Estimated Wait`, `Recommended Arrival`, and the visible **ETA Calculation Formula**.
4. **Operator Queue Actions:** In Window 2, log in as Indore Operator (`9000000002`), complete the active token (`T-004`), call the next farmer, and watch Window 1 update automatically within 12 seconds (or click Refresh).
5. **Simulate Machine Breakdown:** In Window 2, click **Machine Breakdown** under *Live Procurement Simulation Controls*.
6. **Verify Reaction:**
   - Effective Capacity drops (`MIN(10, 40, 40, 40) = 10`), triggering a **Machinery Bottleneck** warning.
   - ETA & Recommended Arrival automatically recalculate.
   - Window 1 receives an in-app **Disruption Notification** and warning banner!
7. **Restore Machine:** Click **Restore Machine** in Window 2 and show capacity + ETA recovering and notifying the farmer.
8. **5-Stage Procurement Tracking:** Start processing a token and advance stages (*Gate → Quality Check → Weighment → Procurement → Simulated Payment*), showing the timestamped history in Window 1.
9. **Admin Analytics:** Log in as Admin (`9000000001`) to show system KPIs, centre-wise capacity bars, capacity warnings, audit logs, and **Reset Demo Data Safely**.
