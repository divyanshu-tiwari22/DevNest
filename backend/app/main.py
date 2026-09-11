from fastapi import FastAPI
from app.routers.usersRoute import router as users_router

app = FastAPI(
    title = "Devpulse",
    version="0.1.0",
)

app.include_router(users_router)


@app.get("/health")
def health_check():
    return {"status": "ok"}