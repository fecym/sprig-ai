from fastapi import APIRouter

from app.api.v1 import (
    auth,
    chat,
    conversations,
    demo_notes,
    health,
    llm_configs,
    message_snapshots,
    messages,
    persona_templates,
    user,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(demo_notes.router)
api_router.include_router(auth.router)
api_router.include_router(user.router)
api_router.include_router(llm_configs.router)
api_router.include_router(persona_templates.router)
api_router.include_router(conversations.router)
api_router.include_router(chat.router)
api_router.include_router(messages.router)
api_router.include_router(message_snapshots.router)
