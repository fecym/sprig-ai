from fastapi import APIRouter

from app.api.v1.deps import UserServiceDep, CurrentUserDep
from app.schemas.common import success_response
from app.schemas.user import UserUpdateRequest

router = APIRouter(prefix="/user", tags=["user"])


@router.patch('')
async def update_user(payload: UserUpdateRequest, service: UserServiceDep, current_user: CurrentUserDep):
    data = await service.update(payload, current_user.id)
    return success_response(message="修改用户资料成功", data=data)
