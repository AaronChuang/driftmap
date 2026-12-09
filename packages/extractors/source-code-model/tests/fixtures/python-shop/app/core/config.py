from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    API_V1_STR: str = "/api/v1"
    PAYMENTS_URL: str = "https://payments.example.com"
    DATABASE_URL: str = "sqlite:///shop.db"


settings = Settings()
