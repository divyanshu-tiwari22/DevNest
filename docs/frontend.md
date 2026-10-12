# Frontend Documentation

The frontend is located in the `frontend/` directory and built with **React 18**, **TypeScript**, and **Vite**.

---

## 1. Tech Stack

- **Framework:** React 18
- **Language:** TypeScript
- **Build Tool / Dev Server:** Vite
- **Linting:** ESLint

---

## 2. Directory Overview

```
frontend/
├── public/              # Static assets (favicons, icons)
├── src/
│   ├── assets/          # Images and SVGs
│   ├── App.css          # App styling
│   ├── App.tsx          # Root React component
│   ├── index.css        # Global CSS
│   └── main.tsx         # Application entry point
├── index.html           # HTML template
├── package.json         # Node.js dependencies and scripts
├── tsconfig.json        # TypeScript configuration
└── vite.config.ts       # Vite build configuration
```

---

## 3. Development Commands

From the `frontend` folder:

```bash
# 1. Install dependencies
npm install

# 2. Run local development server
npm run dev
# Running at: http://localhost:5173

# 3. Build for production
npm run build

# 4. Preview production build
npm run preview

# 5. Run lint checks
npm run lint
```
