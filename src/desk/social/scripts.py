"""把一条指令和对应站的脚本拼成一段立即执行、返回 JSON 文字的代码。"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

PAGE = Path(__file__).resolve().parent / 'page'


@lru_cache(maxsize=None)
def _source(name):
    return (PAGE / f'{name}.js').read_text(encoding='utf-8')


def build(site: str, command: dict) -> str:
    # </ 和 U+2028 在脚本文字里会出问题，写成转义
    packed = json.dumps(command, ensure_ascii=True).replace('</', '<\\/')
    return ("(() => { 'use strict'; try { const cmd = " + packed + ";\n" + _source('common') + '\n' + _source(site) +
            "\nreturn JSON.stringify(run()); } catch (error) { return JSON.stringify({ error: String(error && error.message || error).slice(0, 200) }); } })()")


def unpack(raw) -> dict:
    """页面换掉的一瞬间会拿到空值，当成「还在加载」。"""
    if not isinstance(raw, str) or not raw:
        return {'phase': 'loading', 'error': 'empty'}
    try:
        data = json.loads(raw)
    except ValueError:
        return {'phase': 'loading', 'error': 'invalid'}
    return data if isinstance(data, dict) else {'phase': 'loading', 'error': 'invalid'}
