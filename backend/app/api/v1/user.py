from fastapi import APIRouter

from app.api.v1.deps import CurrentUserDep, UserServiceDep
from app.schemas.common import ApiResponse, success_response
from app.schemas.user import UserOut, UserUpdateRequest

router = APIRouter(prefix="/user", tags=["user"])


@router.patch("", response_model=ApiResponse[UserOut])
async def update_user(
    payload: UserUpdateRequest,
    service: UserServiceDep,
    current_user: CurrentUserDep,
) -> ApiResponse[UserOut]:
    """更新当前登录用户的资料。"""
    data = await service.update(payload, current_user.id)
    return success_response(message="修改用户资料成功", data=data)
