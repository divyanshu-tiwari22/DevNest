# Frontend Documentation

The frontend is located in `frontend/` and is built with **React 19**, **TypeScript**, and **Vite**. It communicates with the DevPulse Node.js + Express backend on `http://localhost:8000` (configurable via `VITE_API_URL`) and supports graceful simulation fallback when the backend is offline.

---

## 1. Tech Stack

- **Framework:** React 19
- **Language:** TypeScript
- **Build Tool / Dev Server:** Vite
- **Linting:** ESLint

---

## 2. Directory Overview

```
frontend/
├── public/                              # Static favicons (favicon.svg, favicon.png, favicon.ico)
├── src/
│   ├── api/
│   │   └── devpulse.ts                  # Typed REST client (`apiRequest`) & TypeScript interfaces
│   ├── hooks/
│   │   └── useDevPulse.ts               # Server health polling hook & fallback datasets
│   ├── components/
│   │   ├── LandingPage.tsx              # Public product landing page with fixed capsule navbar
│   │   ├── AuthPage.tsx                 # Login / Sign Up flow with theme toggle & session redirect
│   │   ├── WorkspaceApp.tsx             # GitHub activity compilation & progress dashboard
│   │   ├── AnalyticsCharts.tsx          # Velocity, commit, and priority breakdown visualizations
│   │   └── Icons.tsx                    # SVG icon components
│   ├── App.tsx                          # Routing, auth state, theme state, and API integration
│   ├── App.css                          # Landing and auth styling
│   ├── Workspace.css                    # Dashboard & analytics workspace styling
│   ├── index.css                        # Global CSS tokens & light/dark mode variables
│   └── main.tsx                         # React entry point
├── index.html                           # HTML template & favicon links
├── package.json                         # Dependencies and scripts
├── tsconfig.json                        # TypeScript configuration
└── vite.config.ts                       # Vite configuration
```

---

## 3. Development Commands

From the `frontend` folder:

```bash
# Install dependencies
npm install

# Run local development server (http://localhost:5173)
npm run dev

# Type-check and build for production
npm run build

# Preview production build
npm run preview

# Run lint checks
npm run lint
```
