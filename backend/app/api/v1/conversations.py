from fastapi import APIRouter, Query

from app.api.v1.deps import ConversationsServiceDep, CurrentUserDep
from app.schemas.common import success_response

router = APIRouter(prefix='/conversations', tags=['conversations'])


@router.get("")
async def list_conversations(
    service: ConversationsServiceDep,
    current_user: CurrentUserDep,
    page: int = Query(1, title="页码"),
    size: int = Query(10, title="每页数量"),
):
    data = await service.list_conversations(page, size, current_user.id)
    return success_response(data=data, message="会话列表获取成功")


#
