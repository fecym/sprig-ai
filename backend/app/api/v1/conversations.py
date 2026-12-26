"""会话查询接口。"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query

from app.api.v1.deps import ConversationsServiceDep, CurrentUserDep
from app.schemas.common import ApiResponse, success_response
from app.schemas.conversations import (
    AiSettingsOut,
    ConversationOut,
    ConversationPageOut,
    ConversationUpdate,
    ConversationUpdateAISettings,
)

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=ApiResponse[ConversationPageOut])
async def list_conversations(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    page: int = Query(1, ge=1, title="页码"),
    size: int = Query(10, ge=1, le=100, title="每页数量"),
) -> ApiResponse[ConversationPageOut]:
    """按页查询当前用户的正常会话。"""
    data = await service.list_conversations(page, size, current_user.id)
    return success_response(data=data, message="会话列表获取成功")


@router.patch("/{conversation_id}", response_model=ApiResponse[ConversationOut])
async def update_conversation(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
    payload: ConversationUpdate,
) -> ApiResponse[ConversationOut]:
    """更新会话。"""
    data = await service.update_conversation(conversation_id, current_user.id, payload)
    return success_response(data=data, message="会话更新成功")


@router.delete("/{conversation_id}", response_model=ApiResponse[None])
async def delete_conversation(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
) -> ApiResponse[None]:
    """软删除当前用户的指定会话，成功时 data 为 null。"""
    await service.delete_conversation(conversation_id, current_user.id)
    # 删除属于无返回内容的动作，按统一契约返回 { code: 0, message, data: null }。
    return success_response(message="会话删除成功")


@router.post("/archived/{conversation_id}", response_model=ApiResponse[None])
async def archive_conversation(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
) -> ApiResponse[None]:
    """归档当前用户的指定会话，成功时 data 为 null。"""
    await service.archive_conversation(conversation_id, current_user.id)
    return success_response(message="会话归档成功")


@router.get(
    "/{conversation_id}/ai-settings",
    response_model=ApiResponse[AiSettingsOut],
)
async def get_conversation_ai_settings(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
) -> ApiResponse[AiSettingsOut]:
    """获取会话的 AI 设置。"""
    data = await service.get_conversation_ai_settings(conversation_id, current_user.id)
    return success_response(data=data, message="获取会话 AI 设置成功")


@router.patch(
    "/{conversation_id}/ai-settings",
    response_model=ApiResponse[AiSettingsOut],
)
async def update_conversation_ai_settings(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
    payload: ConversationUpdateAISettings,
) -> ApiResponse[AiSettingsOut]:
    """更新会话的 AI 设置。"""
    data = await service.update_conversation_ai_settings(
        conversation_id,
        current_user.id,
        payload,
    )
    return success_response(data=data, message="会话 AI 设置更新成功")


@router.post(
    "/{conversation_id}/ai-settings/reset",
    response_model=ApiResponse[AiSettingsOut],
)
async def reset_conversation_ai_settings(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
) -> ApiResponse[AiSettingsOut]:
    """重置会话的 AI 设置。"""
    data = await service.reset_conversation_ai_settings(conversation_id, current_user.id)
    return success_response(data=data, message="会话 AI 设置重置成功")
