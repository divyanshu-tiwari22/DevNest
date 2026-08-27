from fastapi import FastAPI

app = FastAPI(title = "Devpulse")

@app.get("/health")
def health_check():
    return {"status": "ok"}