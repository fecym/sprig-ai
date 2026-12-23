"""项目统一时间工具。

项目统一约定：
- 所有业务时间使用 UTC；
- Python 代码统一调用 utc_now()；
- 数据库模型统一使用 UTCDateTime；
- 前端按用户本地时区展示。

不再提供 utc_now_naive()：SQLite/MySQL 的无时区差异由 UTCDateTime 统一处理。
"""

from datetime import UTC, datetime
from time import perf_counter


def utc_now() -> datetime:
    """返回带 UTC 时区的当前时间。"""
    return datetime.now(UTC)


class Stopwatch:
    """毫秒级计时器。

    - start()：开始计时；
    - elapsed_ms()：查看当前耗时，不停止计时；
    - elapsed_ms(stop=True)：停止计时并返回最终耗时，重复调用返回同一结果。
    - stop()：停止计时并返回最终耗时，重复调用返回同一结果。
    """

    def __init__(self) -> None:
        self._started_at: float | None = None
        self._stopped_at: float | None = None

    def start(self) -> None:
        """开始计时；不允许重复启动同一个实例。"""
        if self._started_at is not None:
            raise RuntimeError("Stopwatch 已经启动")
        self._started_at = perf_counter()
        self._stopped_at = None

    def elapsed_ms(self, *, stop: bool = False) -> int:
        """返回已经过去的毫秒数；stop=True 时同时停止计时。"""
        if self._started_at is None:
            raise RuntimeError("Stopwatch 尚未启动")

        if stop and self._stopped_at is None:
            self._stopped_at = perf_counter()

        ended_at = self._stopped_at if self._stopped_at is not None else perf_counter()
        return max(0, round((ended_at - self._started_at) * 1000))

    def stop(self) -> int:
        return self.elapsed_ms(stop=True)
