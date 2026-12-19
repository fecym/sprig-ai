"""从模型到接口示例的 FastAPI Router。

简化后的链路为：Router -> Service -> SQLAlchemy Model -> PostgreSQL。
Router 只处理 HTTP 参数、调用 Service 和封装统一响应，不写 SQL 和业务规则。
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.schemas.common import ApiResponse, success_response
from app.schemas.demo_note import (
    DemoNoteCreate,
    DemoNoteListData,
    DemoNoteRead,
    DemoNoteUpdate,
)
from app.services.demo_note_service import DemoNoteService

router = APIRouter(prefix="/demo/notes", tags=["demo"])


def get_demo_note_service(
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> DemoNoteService:
    """为当前请求组装 Service；测试中覆盖 get_db_session 即可替换数据库。"""
    return DemoNoteService(session)


@router.get(
    "",
    response_model=ApiResponse[DemoNoteListData],
    summary="列出示例记录",
)
async def list_demo_notes(
    service: Annotated[DemoNoteService, Depends(get_demo_note_service)],
) -> ApiResponse[DemoNoteListData]:
    """查询列表，并转换成统一的 items + next_cursor 结构。"""
    notes = await service.list_notes()
    return success_response(
        DemoNoteListData(items=[DemoNoteRead.model_validate(note) for note in notes])
    )


@router.post(
    "",
    response_model=ApiResponse[DemoNoteRead],
    status_code=status.HTTP_201_CREATED,
    summary="创建示例记录",
)
async def create_demo_note(
    payload: DemoNoteCreate,
    service: Annotated[DemoNoteService, Depends(get_demo_note_service)],
) -> ApiResponse[DemoNoteRead]:
    """创建记录；Schema 校验输入格式，Service 执行业务规则和写事务。"""
    note = await service.create_note(
        title=payload.title,
        content=payload.content,
        is_published=payload.is_published,
    )
    return success_response(DemoNoteRead.model_validate(note))


@router.get(
    "/{note_id}",
    response_model=ApiResponse[DemoNoteRead],
    summary="查看示例记录详情",
)
async def get_demo_note(
    note_id: UUID,
    service: Annotated[DemoNoteService, Depends(get_demo_note_service)],
) -> ApiResponse[DemoNoteRead]:
    """查询单条记录；记录不存在由 Service 抛出统一 AppError。"""
    note = await service.get_note(note_id)
    return success_response(DemoNoteRead.model_validate(note))


@router.patch(
    "/{note_id}",
    response_model=ApiResponse[DemoNoteRead],
    summary="更新示例记录",
)
async def update_demo_note(
    note_id: UUID,
    payload: DemoNoteUpdate,
    service: Annotated[DemoNoteService, Depends(get_demo_note_service)],
) -> ApiResponse[DemoNoteRead]:
    """部分更新；未传字段以 None 传入，Service 会保留原值。"""
    note = await service.update_note(
        note_id,
        title=payload.title,
        content=payload.content,
        is_published=payload.is_published,
    )
    return success_response(DemoNoteRead.model_validate(note))


@router.delete(
    "/{note_id}",
    response_model=ApiResponse[None],
    summary="删除示例记录",
)
async def delete_demo_note(
    note_id: UUID,
    service: Annotated[DemoNoteService, Depends(get_demo_note_service)],
) -> ApiResponse[None]:
    """删除记录；成功时按统一响应结构返回 data=null。"""
    await service.delete_note(note_id)
    return success_response(None)
