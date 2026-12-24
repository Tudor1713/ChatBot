"""每一步只看它用得上的那段聊天。

起草要懂前因后果，判断只看近况，排序只看眼前；翻一整周找话题和记忆是另一件事（见 recall.py）。
这里只裁剪、改写成短格式，不联网、不改原来的 state。
"""
from __future__ import annotations

import time

from .week_context import timestamp

JUDGE_CHARS = 6000
DRAFT_CHARS = 12000
RANK_CHARS = 1800
MESSAGE_COST = 24      # 每条消息的字段名、时间也占篇幅


def brief(message: dict, with_id: bool = True) -> dict:
    """浮点时间戳换成「11-29 14:25」：省字，模型也看得出间隔。"""
    keys = ("id", "from", "name", "kind", "text") if with_id else ("from", "name", "kind", "text")
    item = {k: message[k] for k in keys if message.get(k)}
    if item.get("kind") == "text":
        item.pop("kind")
    stamp = timestamp(message.get("timestamp"))
    if stamp:
        item["t"] = time.strftime("%m-%d %H:%M", time.localtime(stamp))
    return item


def tail(messages: list, chars: int, keep: int = 8) -> list:
    """从末尾往前取，直到用完篇幅；至少留 keep 条，整条整条地取，不截断单条消息。"""
    used, start = 0, len(messages)
    while start > 0:
        used += len(str(messages[start - 1].get("text") or "")) + MESSAGE_COST
        if used > chars and len(messages) - start >= keep:
            break
        start -= 1
    return messages[start:]


def focus_state(state: dict, chars: int, background: int = 6000) -> dict:
    """给判断和排序用的 state：最近一段聊天 + 背景。更早的记录、统计口径都不带。"""
    chat = dict(state.get("chat") or {})
    messages = [m for m in chat.get("messages") or [] if isinstance(m, dict)]
    chat["messages"] = [brief(m, with_id=False) for m in tail(messages, chars)]
    result = {"chat": chat}
    if str(state.get("background") or "").strip():
        result["background"] = str(state["background"])[:background]
    if state.get("history") and len(messages) < 30:
        result["history"] = tail(list(state["history"]), chars // 2, keep=0)
    return result
