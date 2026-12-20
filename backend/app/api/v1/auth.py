from fastapi import APIRouter

from app.api.v1.deps import CurrentUserDep, UserServiceDep
from app.schemas.common import ApiResponse, success_response
from app.schemas.user import UserCreateRequest, UserLoginOut, UserLoginRequest, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register")
async def register(
    payload: UserCreateRequest,
    service: UserServiceDep,
) -> ApiResponse[UserOut]:
    data = await service.create_user(payload)
    return success_response(message="注册成功", data=data)


@router.post("/login")
async def login(
    payload: UserLoginRequest,
    service: UserServiceDep,
) -> ApiResponse[UserLoginOut]:
    data = await service.login(payload)
    return success_response(message="登录成功", data=data)


@router.get("/me")
async def get_me(current_user: CurrentUserDep) -> ApiResponse[UserOut]:
    """返回当前登录用户；Swagger 中该接口会显示 Bearer 认证要求。"""
    return success_response(data=UserOut.model_validate(current_user))


@router.post("/logout")
async def logout(
    current_user: CurrentUserDep,
    service: UserServiceDep,
) -> ApiResponse[None]:
    """退出当前唯一会话，删除 user_token 后旧 JWT 立即失效。"""
    await service.logout(current_user.id)
    return success_response(message="登出成功")
