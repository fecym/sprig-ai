from fastapi import APIRouter

from app.api.v1 import auth, demo_notes, health, llm_configs, persona_templates, user, conversations

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(demo_notes.router)
api_router.include_router(auth.router)
api_router.include_router(user.router)
api_router.include_router(llm_configs.router)
api_router.include_router(persona_templates.router)
api_router.include_router(conversations.router)
