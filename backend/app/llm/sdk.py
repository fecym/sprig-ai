"""读取字典或 SDK 对象字段的统一工具。"""

from typing import Any


def read_field(value: Any, key: str, default: Any = None) -> Any:
    """同时兼容 Pydantic 对象和普通 dict。"""
    if isinstance(value, dict):
        return value.get(key, default)
    return getattr(value, key, default)


async def close_client(client: Any) -> None:
    """关闭 SDK 客户端，释放底层连接。"""
    close = getattr(client, "close", None)
    if close is not None:
        await close()
