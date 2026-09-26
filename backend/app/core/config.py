import os

from dotenv import load_dotenv

load_dotenv()

class Settings:
    database_url: str = os.getenv("DATABASE_URL", "")

    secret_key: str = os.getenv("SECRET_KEY", "")
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "")
    access_token_expire_minutes: int = int(
        os.getenv("ACESS_TOKEN_EXPIRE_MINUTES", "30")
    )



settings = Settings()