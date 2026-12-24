"""OmniToken 用量账本 · Python 版（零依赖，复制进各软件即可用，Python 3.8+）

每调一次大模型，记一行到 ~/.omnitoken/usage/<app>-<YYYY-MM>.jsonl，
OmniToken 的「自研软件」一栏读这些文件。规格见 OmniToken 仓库 docs/app-usage-ledger.md。

    from omnitoken_usage import record
    record(app="chatbot", app_name="ChatBot", base_url=base_url, model=data.get("model"), usage=data.get("usage"))

绝不抛错、不阻塞调用方：写不进去就算了。
"""
from __future__ import annotations

import json
import os
import re
import threading
from datetime import datetime, timezone
from urllib.parse import urlparse

VERSION = 1
_lock = threading.Lock()
_made_dir = ""

__all__ = ["record", "normalize_usage", "provider_from_url", "ledger_dir"]


def ledger_dir() -> str:
    custom = (os.environ.get("OMNITOKEN_USAGE_DIR") or "").strip()
    if custom and os.path.isabs(custom):
        return custom
    return os.path.join(os.path.expanduser("~"), ".omnitoken", "usage")


def _n(value) -> int:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return 0
    return int(round(v)) if v > 0 and v == v and v != float("inf") else 0


def _get(obj, *keys):
    for key in keys:
        if not isinstance(obj, dict):
            return None
        obj = obj.get(key)
    return obj


def _usage_dict(usage):
    if usage is None:
        return None
    if isinstance(usage, dict):
        return usage
    for attr in ("model_dump", "to_dict", "dict"):
        fn = getattr(usage, attr, None)
        if callable(fn):
            try:
                out = fn()
                if isinstance(out, dict):
                    return out
            except Exception:
                pass
    try:
        return dict(vars(usage))
    except Exception:
        return None


def _first_positive(*values) -> int:
    for value in values:
        v = _n(value)
        if v > 0:
            return v
    return 0


def normalize_usage(u):
    """Any vendor's usage object -> {input, output, cacheRead, cacheWrite, reasoning}.
    input excludes cache reads/writes; output includes reasoning. Gateways often add
    every vendor's alias to one usage block, so the shape is decided by the primary
    fields (prompt_tokens / input_tokens_details / input_tokens), never by an alias."""
    u = _usage_dict(u)
    if not u:
        return None
    if "promptTokenCount" in u or "candidatesTokenCount" in u:  # Gemini
        cache_read = _n(u.get("cachedContentTokenCount"))
        reasoning = _n(u.get("thoughtsTokenCount"))
        return {"input": max(0, _n(u.get("promptTokenCount")) - cache_read), "cacheRead": cache_read, "cacheWrite": 0,
                "output": _n(u.get("candidatesTokenCount")) + reasoning, "reasoning": reasoning}
    if "prompt_tokens" in u or "completion_tokens" in u:  # OpenAI chat & compatibles (DeepSeek, 网关…)
        prompt, output = _n(u.get("prompt_tokens")), _n(u.get("completion_tokens"))
        cache_read = min(prompt, _first_positive(_get(u, "prompt_tokens_details", "cached_tokens"),
                                                 u.get("prompt_cache_hit_tokens"), u.get("cached_tokens"),
                                                 u.get("cache_read_input_tokens")))
        cache_write = min(prompt - cache_read, _first_positive(_get(u, "prompt_tokens_details", "cache_write_tokens"),
                                                               u.get("prompt_cache_write_tokens"),
                                                               u.get("cache_creation_input_tokens")))
        if not prompt and not output and _n(u.get("total_tokens")):
            output = _n(u.get("total_tokens"))
        reasoning = min(output, _first_positive(_get(u, "completion_tokens_details", "reasoning_tokens"),
                                                u.get("completion_thinking_tokens"), u.get("reasoning_tokens")))
        return {"input": max(0, prompt - cache_read - cache_write), "cacheRead": cache_read, "cacheWrite": cache_write,
                "output": output, "reasoning": reasoning}
    if "input_tokens" in u or "output_tokens" in u:
        if u.get("input_tokens_details") or u.get("output_tokens_details"):  # OpenAI Responses
            inp, output = _n(u.get("input_tokens")), _n(u.get("output_tokens"))
            cache_read = min(inp, _n(_get(u, "input_tokens_details", "cached_tokens")))
            return {"input": inp - cache_read, "cacheRead": cache_read, "cacheWrite": 0, "output": output,
                    "reasoning": min(output, _n(_get(u, "output_tokens_details", "reasoning_tokens")))}
        return {"input": _n(u.get("input_tokens")), "output": _n(u.get("output_tokens")),  # Anthropic
                "cacheRead": _n(u.get("cache_read_input_tokens")), "cacheWrite": _n(u.get("cache_creation_input_tokens")),
                "reasoning": 0}
    if "total_tokens" in u:  # only a total (some image APIs)
        return {"input": 0, "cacheRead": 0, "cacheWrite": 0, "output": _n(u.get("total_tokens")), "reasoning": 0}
    return None


_PROVIDERS = [
    (r"deepseek\.com$", "deepseek"), (r"minimaxi?\.(com|cn|chat)$", "minimax"), (r"volces\.com$|volcengine", "volcengine"),
    (r"moonshot\.(cn|ai)$", "moonshot"), (r"bigmodel\.cn$|z\.ai$", "zhipu"), (r"openai\.com$", "openai"),
    (r"anthropic\.com$", "anthropic"), (r"dashscope|aliyuncs\.com$", "alibaba"), (r"openrouter\.ai$", "openrouter"),
    (r"siliconflow", "siliconflow"), (r"googleapis\.com$", "google"), (r"klingai|kling", "kling"), (r"x\.ai$", "xai"),
    (r"chatgpt\.com$", "chatgpt"), (r"hunyuan|tencentcloudapi\.com$", "tencent"),
]


def provider_from_url(url) -> str:
    try:
        parsed = urlparse(str(url or ""))
        host = (parsed.hostname or "").lower()
        port = str(parsed.port or "")
    except Exception:
        return ""
    if not host:
        return ""
    if host in ("127.0.0.1", "localhost", "::1"):
        return {"8788": "workbuddy", "8791": "codex-relay", "11434": "ollama", "1234": "lmstudio"}.get(port, "local")
    for pattern, name in _PROVIDERS:
        if re.search(pattern, host):
            return name
    return host


def _slug(value) -> str:
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9._-]+", "-", str(value or "").lower()))[:48]


def record(app, usage=None, model=None, app_name=None, base_url=None, provider=None,
           feature=None, session=None, cost=None, requests=1):
    """记一次调用。usage 可以是任何一家接口回来的 usage（dict 或 SDK 对象），
    也可以是已拆好的 {input, output, cacheRead, cacheWrite, reasoning}。"""
    try:
        app_id = _slug(app)
        if not app_id:
            return None
        u = _usage_dict(usage) or {}
        if any(k in u for k in ("input", "output", "cacheRead")):
            t = {k: _n(u.get(k)) for k in ("input", "output", "cacheRead", "cacheWrite", "reasoning")}
        else:
            t = normalize_usage(u)
        try:
            cost_value = float(cost) if cost is not None else 0.0
        except (TypeError, ValueError):
            cost_value = 0.0
        if not t and cost_value <= 0:
            return None
        t = t or {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0, "reasoning": 0}
        if t["input"] + t["output"] + t["cacheRead"] + t["cacheWrite"] == 0 and cost_value <= 0:
            return None
        now = datetime.now(timezone.utc)
        line = {
            "v": VERSION,
            "ts": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "app": app_id,
            "appName": str(app_name or app)[:60],
            "provider": str(provider or provider_from_url(base_url) or "")[:40],
            "model": str(model or "unknown")[:120],
            "input": t["input"], "output": t["output"], "cacheRead": t["cacheRead"],
            "cacheWrite": t["cacheWrite"], "reasoning": t["reasoning"],
            "requests": _n(requests) or 1,
        }
        if feature:
            line["feature"] = str(feature)[:40]
        if session:
            line["session"] = str(session)[:120]
        if cost_value > 0:
            line["cost"] = cost_value
        global _made_dir
        directory = ledger_dir()
        local = datetime.now()
        path = os.path.join(directory, f"{app_id}-{local.year:04d}-{local.month:02d}.jsonl")
        data = (json.dumps(line, ensure_ascii=False) + "\n").encode("utf-8")
        with _lock:
            if _made_dir != directory:
                os.makedirs(directory, exist_ok=True)
                _made_dir = directory
            with open(path, "ab") as handle:
                handle.write(data)
        return line
    except Exception:
        return None
