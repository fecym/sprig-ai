from fastapi import APIRouter

from app.api.v1 import auth, demo_notes, health, user

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(demo_notes.router)
api_router.include_router(auth.router)
api_router.include_router(user.router)
