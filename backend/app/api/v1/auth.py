from fastapi import APIRouter

from app.api.v1.deps import UserServiceDep
from app.schemas.common import success_response
from app.schemas.user import UserCreateRequest, UserLoginRequest

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register")
async def register(payload: UserCreateRequest, service: UserServiceDep):
    data = await service.create_user(payload)
    return success_response(message="注册成功", data=data)


@router.post("/login")
async def login(payload: UserLoginRequest, service: UserServiceDep):
    data = await service.login(payload)
    return success_response(message="登录成功", data=data)


@router.post("/logout")
async def logout():
    return success_response(message="登出成功")
