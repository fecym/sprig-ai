"""消息快照查询接口。

本模块只承载 `/message-snapshots` 下的快照只读接口。
会话相关接口放在 conversations.py，快照生成和更新由聊天生成流程维护，
避免把快照查询职责混入会话模块。
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query

from app.api.v1.deps import CurrentUserDep, SnapshotServiceDep
from app.schemas.common import ApiResponse, success_response
from app.schemas.messages import MessageSnapshotOut, MessageSnapshotPageOut

# 快照使用独立路由前缀，接口路径和 Swagger 分组都不与会话接口混在一起。
router = APIRouter(prefix="/message-snapshots", tags=["message-snapshots"])


@router.get("", response_model=ApiResponse[MessageSnapshotPageOut])
async def get_message_snapshots(
    service: SnapshotServiceDep,
    current_user: CurrentUserDep,
    page: int = Query(1, ge=1, title="页码"),
    size: int = Query(10, ge=1, le=100, title="每页数量"),
) -> ApiResponse[MessageSnapshotPageOut]:
    """分页查询当前用户的快照列表。

    路由层只负责接收并校验 page/size，以及注入当前登录用户；
    用户隔离、会话过滤、排序和分页查询统一放在 SnapshotService 中处理。
    """
    data = await service.get_message_snapshots(page, size, current_user.id)
    return success_response(data=data, message="获取消息快照成功")


@router.get("/{message_id}", response_model=ApiResponse[MessageSnapshotOut])
async def get_message_snapshot_detail(
    service: SnapshotServiceDep,
    current_user: CurrentUserDep,
    message_id: UUID,
) -> ApiResponse[MessageSnapshotOut]:
    """按助手消息 ID 查询当前用户的快照详情。

    快照与助手消息一一对应，message_id 全局唯一，因此接口路径不需要 conversation_id。
    current_user 由 JWT 鉴权依赖解析；服务层仍会通过消息所属会话校验用户归属，
    避免仅凭 message_id 越权读取其他用户的快照。
    """
    # 路由层不拼接权限条件，统一交给快照服务完成当前用户归属校验。
    data = await service.get_snapshot_detail(message_id, current_user.id)
    return success_response(data=data, message="获取消息快照详情成功")
