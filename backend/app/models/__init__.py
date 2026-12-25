# Alembic 通过导入本包收集 Base.metadata；新增 Model 后必须在这里导入并加入 __all__。
from app.models.conversation_ai_settings import ConversationAISettings
from app.models.conversations import Conversations
from app.models.demo_note import DemoNoteModel
from app.models.llm_configs import LlmConfigs
from app.models.messages import Message, MessageRole, MessageSnapshot, MessageStatus
from app.models.persona_templates import PersonaTemplate
from app.models.user import User, UserToken

__all__ = [
    "Conversations",
    "ConversationAISettings",
    "DemoNoteModel",
    "LlmConfigs",
    "Message",
    "MessageRole",
    "MessageSnapshot",
    "MessageStatus",
    "PersonaTemplate",
    "User",
    "UserToken",
]
