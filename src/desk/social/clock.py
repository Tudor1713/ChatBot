"""把页面上的时间文字读成时间戳，再给一串消息排出严格递增的时间。"""
from __future__ import annotations

import re
import time
from datetime import datetime, timedelta

_WEEK_ZH = {'一': 0, '二': 1, '三': 2, '四': 3, '五': 4, '六': 5, '日': 6, '天': 6}
_WEEK_EN = {'mon': 0, 'tue': 1, 'wed': 2, 'thu': 3, 'fri': 4, 'sat': 5, 'sun': 6}
_MONTH_EN = {name: i + 1 for i, name in enumerate(
    ('jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'))}
_HALF = {'凌晨': 0, '早上': 0, '上午': 0, '中午': 12, '下午': 12, '傍晚': 12, '晚上': 12, 'am': 0, 'pm': 12}


def _clock(text):
    """文字里的 HH:MM → (时, 分)；带上午下午 / AM PM 的换成 24 小时制。没有时刻返回 None。"""
    match = re.search(r'(?<!\d)(\d{1,2})[:：](\d{2})(?:[:：]\d{2})?\s*(am|pm)?', text)
    if not match:
        return None
    hour, minute = int(match[1]), int(match[2])
    if hour > 23 or minute > 59:
        return None
    half = match[3] or next((word for word in _HALF if len(word) == 2 and word in text[:match.start()]), None)
    if half is not None and half in _HALF:
        if _HALF[half] and hour < 12 and not (half == '中午' and hour == 11):
            hour += 12
        elif not _HALF[half] and hour == 12:
            hour = 0
    return hour, minute


def parse(text, now=None):
    """认得的写法返回时间戳，认不得返回 None；算出来在未来的一律当成认不得。"""
    text = re.sub(r'\s+', ' ', str(text or '')).strip().lower()
    if not text or len(text) > 48:
        return None
    now = time.time() if now is None else float(now)
    today = datetime.fromtimestamp(now)
    if text in ('刚刚', '刚才', 'now', 'just now'):
        return now
    match = re.search(r'(\d+)\s*(秒|分钟|分|小时|天|周|s|m|min|h|hr|d|w)(?:钟)?(?:前| ago)?$', text)
    if match and re.fullmatch(r'\d+\s*(?:秒钟?|分钟?|小时|天|周|s|m|min|h|hr|d|w)(?:前| ago)?', text):
        unit = {'秒': 1, 's': 1, '分': 60, '分钟': 60, 'm': 60, 'min': 60, '小时': 3600, 'h': 3600, 'hr': 3600,
                '天': 86400, 'd': 86400, '周': 604800, 'w': 604800}[match[2]]
        return now - int(match[1]) * unit
    at = _clock(text)
    day = None
    rest = re.sub(r'\d{1,2}[:：]\d{2}(?:[:：]\d{2})?\s*(?:am|pm)?', ' ', text)
    if (match := re.search(r'(20\d{2})\s*[年/.\-]\s*(\d{1,2})\s*[月/.\-]\s*(\d{1,2})', rest)):
        day = _date(int(match[1]), int(match[2]), int(match[3]))
    elif (match := re.search(r'(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*日?', rest)) or \
            (match := re.fullmatch(r'\s*(\d{1,2})\s*[/\-]\s*(\d{1,2})\s*', rest)):
        day = _past(today, int(match[1]), int(match[2]))
    elif (match := re.search(r'\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:,? (20\d{2}))?', rest)):
        month = _MONTH_EN[match[1]]
        day = _date(int(match[3]), month, int(match[2])) if match[3] else _past(today, month, int(match[2]))
    elif '前天' in rest:
        day = today - timedelta(days=2)
    elif '昨天' in rest or 'yesterday' in rest:
        day = today - timedelta(days=1)
    elif (match := re.search(r'(?:星期|周)([一二三四五六日天])', rest)):
        day = _weekday(today, _WEEK_ZH[match[1]])
    elif (match := re.search(r'\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b', rest)):
        day = _weekday(today, _WEEK_EN[match[1]])
    elif at and (not rest.strip() or '今天' in rest or 'today' in rest or any(w in rest for w in _HALF if len(w) == 2)):
        day = today
    if day is None:
        return None
    hour, minute = at or (12, 0)
    value = day.replace(hour=hour, minute=minute, second=0, microsecond=0).timestamp()
    if at is None:
        value = min(value, now)
    return value if value <= now + 90 else None


def _date(year, month, day):
    try:
        return datetime(year, month, day)
    except ValueError:
        return None


def _past(today, month, day):
    """只写月日的：今年还没到这天，说的就是去年。"""
    found = _date(today.year, month, day)
    if found and found.date() > today.date():
        found = _date(today.year - 1, month, day)
    return found


def _weekday(today, wanted):
    return today - timedelta(days=(today.weekday() - wanted) % 7 or 7)


def stamp(messages, now=None, floor=0.0, tail=None):
    """给按先后排好的消息填 timestamp，保证一条比一条晚。

    每条可以带 stamp（页面内部的毫秒数）或 time（紧挨着它的时间文字）。两头都没有时间的，
    贴着最近一个已知时间排；一个都没有时从 tail（默认是现在）往回排。floor 是已经收下的最后一条。
    """
    now = time.time() if now is None else float(now)
    known = []
    for message in messages:
        value = message.get('stamp')
        value = float(value) / 1000 if isinstance(value, (int, float)) and value > 1e11 else None
        if value is None and message.get('time'):
            value = parse(message['time'], now)
        known.append(value if value is not None and value <= now + 90 else None)
    count = len(messages)
    first = next((i for i, value in enumerate(known) if value is not None), None)
    if first is None:
        anchor = min(now, tail) if tail else now
        times = [anchor - (count - 1 - i) for i in range(count)]
    else:
        times = [known[first] - (first - i) for i in range(first)]
        last = known[first]
        for value in known[first:]:
            last = value if value is not None else last + 1
            times.append(last)
    previous = float(floor or 0)
    for i, value in enumerate(times):
        value = min(value, now + 90)
        previous = value if value > previous else previous + 0.001
        messages[i]['timestamp'] = round(previous, 3)
        messages[i]['time_exact'] = known[i] is not None
    return messages
