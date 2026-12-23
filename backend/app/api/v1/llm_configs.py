from uuid import UUID

from fastapi import APIRouter

from app.api.v1.deps import CurrentUserDep, LlmConfigsServiceDep
from app.schemas.common import ApiResponse, success_response
from app.schemas.llm_configs import (
    CreateLLMConfigRequest,
    LLMConfigOut,
    LLMConfigTestResult,
    UpdateLLMConfigRequest,
)

router = APIRouter(prefix="/llm-configs", tags=["llm-configs"])


@router.get("", response_model=ApiResponse[list[LLMConfigOut]])
async def get_llm_configs(
    service: LlmConfigsServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[list[LLMConfigOut]]:
    """查询当前用户的所有 LLM 配置。"""
    configs = await service.get_llm_configs(current_user.id)
    data = [LLMConfigOut.model_validate(config) for config in configs]
    return success_response(message="获取LLM配置成功", data=data)


@router.post("", response_model=ApiResponse[LLMConfigOut])
async def create_llm_config(
    payload: CreateLLMConfigRequest,
    service: LlmConfigsServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[LLMConfigOut]:
    """创建 LLM 配置并返回不含密钥明文的配置信息。"""
    config = await service.create_llm_config(payload, current_user.id)
    data = LLMConfigOut.model_validate(config)
    return success_response(message="创建LLM配置成功", data=data)


@router.patch("/{llm_config_id}", response_model=ApiResponse[LLMConfigOut])
async def update_llm_config(
    llm_config_id: UUID,
    payload: UpdateLLMConfigRequest,
    service: LlmConfigsServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[LLMConfigOut]:
    """更新 LLM 配置并返回不含密钥明文的配置信息。"""
    config = await service.update_llm_config(llm_config_id, payload, current_user.id)
    data = LLMConfigOut.model_validate(config)
    return success_response(message="更新LLM配置成功", data=data)


@router.delete("/{llm_config_id}", response_model=ApiResponse[bool])
async def delete_llm_config(
    llm_config_id: UUID,
    service: LlmConfigsServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[bool]:
    """删除 LLM 配置。"""
    data = await service.delete_llm_config(llm_config_id, current_user.id)
    return success_response(message="删除LLM配置成功", data=data)


@router.post("/{llm_config_id}/test", response_model=ApiResponse[LLMConfigTestResult])
async def test_llm_config(
    llm_config_id: UUID,
    service: LlmConfigsServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[LLMConfigTestResult]:
    """测试 LLM 配置，并返回耗时和可读结果。"""
    data = await service.test_llm_config(llm_config_id, current_user.id)
    return success_response(message="测试LLM配置成功", data=data)
