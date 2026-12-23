# Alembic 通过导入本包收集 Base.metadata；新增 Model 后必须在这里导入并加入 __all__。
from app.models.demo_note import DemoNoteModel
from app.models.llm_configs import LlmConfigs
from app.models.user import User, UserToken

__all__ = ["DemoNoteModel", "User", "UserToken", "LlmConfigs"]
