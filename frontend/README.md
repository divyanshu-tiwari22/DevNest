# DevNest Frontend

React 19 + TypeScript + Vite SPA for the DevNest GitHub Activity & Engineering Intelligence platform.

Connects to the Python 3.11 / FastAPI backend (`http://localhost:8000` by default, configurable via `VITE_API_URL` in `.env`, interactive API docs at `http://localhost:8000/docs`).

## Commands

```bash
npm install      # Install dependencies
npm run dev      # Start Vite dev server at http://localhost:5173
npm run lint     # Run ESLint checks
npm run build    # Run TypeScript check (`tsc -b`) and production Vite build -> dist/
npm run preview  # Preview built production bundle locally
```

## Docker

Built via `frontend/Dockerfile` (`node:22-alpine` -> `nginx:1.27-alpine` with `frontend/nginx.conf`) and wired into root `docker-compose.yml` on port `5173`.
