# Frontend Architecture (`frontend/`)

DevNest's UI is built with **React 19 + TypeScript + Vite 8** using vanilla CSS variables tuned for GitHub-authentic dark and light palettes.

## Source Layout

```
frontend/src/
|-- main.tsx                      # React root wrapped with ErrorBoundary
|-- App.tsx                       # Hash routing (#landing, #login, #register, #forgot-password, #reset-password, #app)
|-- api/devnest.ts                # Typed REST client parsing FastAPI string/array validation details
|-- hooks/useDevNest.ts           # Server health polling (/health) and baseline dashboard state constructors
|-- utils/authValidation.ts       # Password strength, match check, email/username/handle validation
|-- components/
    |-- ErrorBoundary.tsx         # Resilient render recovery screen preventing unhandled blank pages
    |-- LandingPage.tsx           # Public feature overview highlighting Python 3.11 + FastAPI backend modules
    |-- AuthPage.tsx              # Login, registration (eye toggles + confirm match), forgot & reset password views
    |-- WorkspaceApp.tsx          # Overview, PRs, Issues, Analytics, Priority Signals, Repos, Webhooks, Settings
    |-- AnalyticsCharts.tsx       # 14-day cycle time, review latency, CI reliability, and category charts
    |-- Icons.tsx                 # Custom inline SVG icon suite
```

## Error Handling & Validation Alignment

- `frontend/src/api/devnest.ts` handles FastAPI HTTP errors cleanly whether `detail` is returned as a single string or a Pydantic v2 validation array.
- `WorkspaceApp.tsx` guards searchable text attributes cleanly against null values before running filter predicates, and `ErrorBoundary.tsx` wraps `<App />` so runtime exceptions render an actionable recovery view rather than a blank viewport.
- Auth forms perform immediate client-side validation synchronized 1:1 with `app/core/validation.py` on the FastAPI backend.
