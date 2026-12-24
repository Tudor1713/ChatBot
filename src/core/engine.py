"""Platform independent model judgments, genuine drafts, and optional ranking.

Public API: analyze(messages, config, background='', history=None, reply_to=None)
            test_connection(config)
No Qt, OCR, file IO, environment mutation, or dependency on the desktop shell.
"""
from __future__ import annotations

from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
import math
import time

from .client import ProviderError, post_json, resolve_decision, resolve_reply
from .draft import Draft, draft_candidates, draft_bundle
from .focus import JUDGE_CHARS, RANK_CHARS, focus_state
from .recall import recall
from .week_context import select_week, build_week_state
from .questions import RANK_KEYS, build_rank_question, build_state, judge_questions
from .model_profile import profile_for


INTENTS = {"confirm_you_care": "确认你是否在意", "vent_anger": "表达不满或委屈", "request_action": "希望你采取行动", "seek_explanation": "想了解原因", "casual_chat": "轻松聊天", "close_topic": "准备结束话题"}
NEEDS = {"apology": "真诚道歉", "action": "具体行动", "explanation": "清楚解释", "care": "被在意和理解", "nothing": "暂时无需更多回应"}
ACTIONS = {"check_history": "先核对聊天记录和事实", "apologize": "为已确认的问题道歉", "give_commitment": "给出能兑现的承诺", "explain": "说明已知事实", "acknowledge": "先表达理解", "say_less": "少说一点，给对方空间", "make_plan": "商量具体安排"}


def _number(value, low=0.0, high=1.0):
    if isinstance(value, bool) or not isinstance(value, (float, int)):
        return None
    try:
        return float(value) if low <= value <= high and math.isfinite(value) else None
    except (ValueError, OverflowError):
        return None


def _usage(raw):
    if not isinstance(raw, dict):
        return {}
    return {k: v for k, v in raw.items() if k in {"input_tokens", "output_tokens", "prompt_tokens", "completion_tokens", "total_tokens", "cost"} and _number(v, 0, 1e12) is not None}


def _answers(response: dict, questions: dict) -> tuple[dict, dict, list[str]]:
    """Read typed maps only; never interpret chat completion text as a typed judgment."""
    if not isinstance(response, dict):
        raise ProviderError("模型返回结构不正确。")
    body = response
    if "answers" not in body:
        for key in ("data", "result"):
            if isinstance(response.get(key), dict) and "answers" in response[key]:
                body = response[key]
                break
    raw = body.get("answers")
    if not isinstance(raw, dict) or not raw:
        raise ProviderError("接口没有返回 typed answers，请确认使用 decisions/systemone 协议。")
    answers, missing = {}, []
    for key, question in questions.items():
        item = raw.get(key)
        kind = question["type"]
        if not isinstance(item, dict) or item.get("type", kind) != kind:
            missing.append(key)
            continue
        parsed = {"type": kind}
        if kind == "choice":
            choice = item.get("choice")
            if not isinstance(choice, str) or choice not in question["criteria"]:
                missing.append(key)
                continue
            parsed["choice"] = choice
            parsed["confidence"] = _number(item.get("confidence"))
            if isinstance(item.get("why"), str) and item["why"].strip():
                parsed["why"] = item["why"].strip().rstrip("。")[:30]
            if isinstance(item.get("flags"), dict):
                parsed["flags"] = {k: v.strip()[:20] for k, v in item["flags"].items()
                                   if k in question["criteria"] and isinstance(v, str) and v.strip()}
            probabilities = item.get("probabilities")
            parsed["probabilities"] = {k: _number(probabilities.get(k)) for k in question["criteria"]} if isinstance(probabilities, dict) else {}
        elif kind == "score":
            score = _number(item.get("score"), 0, len(question["criteria"]) - 1)
            if score is None:
                missing.append(key)
                continue
            parsed.update(score=score, confidence=_number(item.get("confidence")))
        else:
            probability = _number(item.get("noul"))
            if probability is None:
                missing.append(key)
                continue
            parsed["noul"] = probability
        answers[key] = parsed
    if not answers:
        raise ProviderError("模型返回了空白或无效判断，未生成分析。")
    return answers, _usage(body.get("usage", response.get("usage"))), missing


def _ask(route, state, questions, timeout):
    response = post_json(route, {"model": route.model, "state": state, "questions": questions}, timeout=timeout)
    return _answers(response, questions)


def _options(config):
    try:
        limit = max(3, min(int(config.get("context_limit", 10)), 200))
        maximum=120 if profile_for(config.get('model_name')) else 60
        timeout = max(1, min(float(config.get("timeout", maximum if config.get('context_days') == 7 else 20)), maximum))
        if not math.isfinite(timeout):
            raise ValueError
    except (TypeError, ValueError):
        raise ProviderError("上下文条数或超时配置不正确。") from None
    return limit, timeout


def _suggestions(draft, ranked=None):
    """界面用的五条建议：文字、走的是哪条路、排在第一的理由、有没有要留意的地方。"""
    ranked = ranked or {}
    keys = RANK_KEYS[:len(draft.candidates)]
    probabilities, flags = ranked.get("probabilities") or {}, ranked.get("flags") or {}
    best = keys.index(ranked["choice"]) if ranked.get("choice") in keys else None
    items = [{"text": text, "angle": draft.angles.get(text, ""), "score": probabilities.get(key),
              "reason": (ranked.get("why") or "最合适") if index == best else "", "flag": flags.get(key, "")}
             for index, (key, text) in enumerate(zip(keys, draft.candidates))]
    return items, best


def _judgment(answers):
    intent, need = answers.get("true_intent", {}), answers.get("she_needs", {})
    should = answers.get("should_reply_now", {}).get("noul")
    return {
        "intent": INTENTS.get(intent.get("choice")), "need": NEEDS.get(need.get("choice")),
        "action": ACTIONS.get(answers.get("best_action", {}).get("choice")),
        "risk": answers.get("danger_level", {}).get("score"),
        "should_reply": should >= 0.5 if should is not None else None,
        "should_reply_probability": should, "urgency": None,
        "confidence": intent.get("confidence"), "confidence_source": "true_intent",
        "answers": answers, "judgment_available": bool(answers),
    }


def analyze(messages, config, background="", history=None, reply_to=None, context_meta=None, previous=None, on_partial=None):
    """起草、判断同时开始；起草一回来就排序，不等判断。翻一周找话题（config['recall']）也并行，不拖慢回复。

    previous={'answers': {...}}：对话没变、只是「换一批」时沿用上次的判断，只重写并重新排序回复。
    on_partial(dict)：哪一步先好就先交出哪一步，字段和最终结果一致；全部做完后仍返回完整结果。
    """
    started = time.monotonic()
    decision = resolve_decision(config)
    limit, timeout = _options(config)
    if config.get('context_days') == 7:
        if context_meta is None:
            messages, context_meta=select_week(messages,time.time(),complete=False,source='collected')
        state=build_week_state(messages,config,context_meta,background,reply_to)
    else:
        state = build_state(messages, str(config.get("relationship") or "未指定关系"), keep=limit, reply_to=reply_to, background=background, history=history)
    if not state["chat"]["messages"]:
        raise ProviderError("还没有可分析的文字消息。")
    warnings = []
    try:
        reply = resolve_reply(config, decision)
    except ProviderError as exc:
        reply = None
        warnings.append("回复配置不可用：" + str(exc))
    if reply is None and not warnings:
        warnings.append("当前为模型判断模式。此接口不生成回复；请在高级设置配置回复模型、地址和密钥。")
    # 「最近 N 条」是用户自己定的范围，不再裁；一整周才只留近况。
    judge_chars = JUDGE_CHARS if config.get('context_days') == 7 else 10 ** 9
    chat_model = getattr(decision, "mode", "") == "chat_json"
    questions = judge_questions(brief=chat_model)
    originals = {str(m.get('id')): m for m in state['chat']['messages'] if m.get('id')}
    reused = previous.get("answers") if isinstance(previous, dict) and isinstance(previous.get("answers"), dict) else None

    def tell(**fields):
        if on_partial:
            on_partial({**fields, "partial": True, "latency_ms": round((time.monotonic() - started) * 1000)})

    draft, ranked, answers = Draft([]), {}, reused or {}
    topics, memory, recalled = {}, [], False
    usage = {"judge": {}, "draft": {}, "rank": {}, "recall": {}}
    judgment_error = None
    with ThreadPoolExecutor(max_workers=4, thread_name_prefix="chatbot-model") as pool:
        jobs = {}
        if not reused:
            jobs[pool.submit(_ask, decision, focus_state(state, judge_chars), questions, timeout)] = "judge"
        if reply:
            options = {"redo": config["redo"]} if config.get("redo") else {}
            jobs[pool.submit(draft_bundle, reply, state, config.get("style", ""), timeout, **options)] = "draft"
            if config.get("recall"):
                jobs[pool.submit(recall, reply, state, timeout)] = "recall"
        while jobs:
            for job in wait(jobs, return_when=FIRST_COMPLETED).done:
                step = jobs.pop(job)
                try:
                    value = job.result()
                except ProviderError as exc:
                    if step == "judge":
                        judgment_error = exc
                        warnings.append('对话判断暂不可用，回复建议仍可使用：' + str(exc))
                    elif step == "draft":
                        warnings.append("候选生成失败：" + str(exc))
                    elif step == "rank" and not judgment_error:
                        warnings.append("候选排序不可用：" + str(exc))
                    continue        # 话题这一步没成，下一轮会再翻，不用打扰
                if step == "judge":
                    answers, usage["judge"], missing = value
                    if missing:
                        warnings.append("部分判断缺失或格式无效，界面保留为空。")
                    tell(**_judgment(answers))
                elif step == "draft":
                    draft = Draft(*value)
                    usage["draft"] = _usage(draft.usage)
                    topics, memory = draft.topics or topics, list(draft.memory) or memory
                    tell(candidates=_suggestions(draft)[0], best_index=None, read=dict(draft.read))
                    if len(draft.candidates) >= 2:
                        jobs[pool.submit(_ask, decision, focus_state(state, RANK_CHARS, 2000),
                                         build_rank_question(draft.candidates, brief=chat_model), timeout)] = "rank"
                elif step == "rank":
                    ranked, usage["rank"] = value[0].get("best_reply", {}), value[1]
                    items, best = _suggestions(draft, ranked)
                    tell(candidates=items, best_index=best, read=dict(draft.read))      # 荐哪条不用等话题翻完
                else:
                    topics, memory, recalled = value[0], value[1], True
                    usage["recall"] = _usage(value[2])
    if not answers and not draft.candidates:
        raise judgment_error or ProviderError('本次判断与回复生成均未完成，请稍后重试。')
    if len(draft.candidates) in (1, 2):
        warnings.append(f'这次只写出 {len(draft.candidates)} 条，可以换一批。')
    for group in topics.values():
        for topic in group:
            topic['evidence']=[{'id':id,'text':originals[id]['text'][:500],
                                'side':originals[id]['from']} for id in topic['evidence_ids'] if id in originals]
    candidates, best_index = _suggestions(draft, ranked)
    return {
        "session_id": config.get("session_id"), **_judgment(answers),
        "read": dict(draft.read), "candidates": candidates, "best_index": best_index,
        "topics": topics, "topics_fresh": recalled, "memory_candidates": memory,
        "context_window": context_meta, "usage": usage,
        "latency_ms": round((time.monotonic() - started) * 1000),
        "updated_at": datetime.now(timezone.utc).isoformat(), "warning": " ".join(warnings) or None,
    }


def test_connection(config):
    """Explicit user action only: tiny real typed request; no chat history sent."""
    decision = resolve_decision(config)
    _, timeout = _options(config)
    questions = {"connection": {"type": "noul", "instructions": "Does the state contain the word ready?"}}
    _ask(decision, {"status": "ready"}, questions, timeout)
    try:
        reply = resolve_reply(config, decision)
        if reply:
            state = build_state([{"side": "other", "text": "你好"}], "连接测试")
            draft_candidates(reply, state, timeout=timeout)
            return {"success": True, "message": "模型判断与回复生成均已连通。", "mode": decision.mode, "generation_available": True}
        message = "模型判断已连通。当前服务仅提供判断；在高级设置配置生成模型后可获得候选回复。"
    except ProviderError as exc:
        message = "模型判断已连通，回复生成暂不可用：" + str(exc)
    return {"success": True, "message": message, "mode": decision.mode, "generation_available": False}
