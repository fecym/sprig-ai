"""性格模板接口。"""

from uuid import UUID

from fastapi import APIRouter, status

from app.api.v1.deps import CurrentUserDep, PersonaTemplatesServiceDep
from app.schemas.common import ApiResponse, success_response
from app.schemas.persona_templates import (
    PersonaTemplateCreateRequest,
    PersonaTemplateListOut,
    PersonaTemplateOut,
    PersonaTemplateUpdateRequest,
)

router = APIRouter(prefix="/persona-templates", tags=["persona-templates"])


@router.get("", response_model=ApiResponse[PersonaTemplateListOut])
async def list_persona_templates(
    service: PersonaTemplatesServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[PersonaTemplateListOut]:
    """查询系统内置模板和当前用户自定义模板。"""
    templates = await service.list_persona_templates(current_user.id)
    data = PersonaTemplateListOut(
        items=[PersonaTemplateOut.model_validate(template) for template in templates],
        next_cursor=None,
    )
    return success_response(data=data)


@router.get("/{template_id}", response_model=ApiResponse[PersonaTemplateOut])
async def get_persona_template(
    template_id: UUID,
    service: PersonaTemplatesServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[PersonaTemplateOut]:
    """查看单个性格模板。"""
    template = await service.get_persona_template(template_id, current_user.id)
    return success_response(data=PersonaTemplateOut.model_validate(template))


@router.post(
    "",
    response_model=ApiResponse[PersonaTemplateOut],
    status_code=status.HTTP_201_CREATED,
)
async def create_persona_template(
    payload: PersonaTemplateCreateRequest,
    service: PersonaTemplatesServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[PersonaTemplateOut]:
    """创建用户自定义性格模板。"""
    template = await service.create_persona_template(payload, current_user.id)
    return success_response(
        message="创建性格模板成功",
        data=PersonaTemplateOut.model_validate(template),
    )


@router.patch("/{template_id}", response_model=ApiResponse[PersonaTemplateOut])
async def update_persona_template(
    template_id: UUID,
    payload: PersonaTemplateUpdateRequest,
    service: PersonaTemplatesServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[PersonaTemplateOut]:
    """修改用户自己的性格模板。"""
    template = await service.update_persona_template(template_id, payload, current_user.id)
    return success_response(
        message="修改性格模板成功",
        data=PersonaTemplateOut.model_validate(template),
    )


@router.delete("/{template_id}", response_model=ApiResponse[None])
async def delete_persona_template(
    template_id: UUID,
    service: PersonaTemplatesServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[None]:
    """删除用户自己的性格模板。"""
    await service.delete_persona_template(template_id, current_user.id)
    return success_response(message="删除性格模板成功")
