"""回复要接着当前这一段往前聊，不复读已经说过的话。全部是合成数据。"""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from core.client import Route
from core.draft import (SYSTEM_PROMPT, _material, draft_bundle, drop_echoes, is_echo,
                        recent_start)
from core.questions import build_rank_question

BASE = 1_764_000_000.0


def row(i, side, text, at):
    return {'id': f'm{i}', 'from': side, 'text': text, 'timestamp': at}


def week_rows():
    """上午聊吃饭（30 条），隔两小时后聊同事跳槽（10 条），最后一条是对方。"""
    rows = [row(i, 'me' if i % 2 else 'other', f'早上的话{i}', BASE + i * 60) for i in range(30)]
    later = BASE + 30 * 60 + 7200
    talk = [('other', '你听说老周要跳槽了吗'), ('me', '他说他要去北京工作'), ('other', '真的假的'),
            ('me', '他自己发朋友圈说的'), ('other', '那边给得多吧'), ('me', '听说翻倍'),
            ('other', '难怪'), ('me', '我都有点心动'), ('other', '你也想走啊'), ('other', '别吧哈哈哈')]
    rows += [row(30 + i, side, text, later + i * 60) for i, (side, text) in enumerate(talk)]
    return rows


class RecentWindowTests(unittest.TestCase):
    def test_window_stops_at_long_gap(self):
        self.assertEqual(recent_start(week_rows()), 30)

    def test_short_tail_still_keeps_eight_messages(self):
        rows = week_rows()[:33]          # 空档后只有 3 条
        self.assertEqual(len(rows) - recent_start(rows), 8)

    def test_no_timestamps_caps_at_24(self):
        rows = [{'from': 'me' if i % 2 else 'other', 'text': f'话{i}'} for i in range(60)]
        self.assertEqual(len(rows) - recent_start(rows), 24)

    def test_empty_and_single(self):
        self.assertEqual(recent_start([]), 0)
        self.assertEqual(recent_start([row(0, 'other', '在吗', BASE)]), 0)


class MaterialTests(unittest.TestCase):
    def setUp(self):
        self.state = {'chat': {'relationship': '朋友', 'messages': week_rows(), 'latest_from': 'other'},
                      'background': '合成背景', 'my_interests': ''}

    def test_now_block_is_last_and_lists_my_recent_lines(self):
        material = _material(self.state, '风格')
        self.assertEqual(list(material)[-1], 'now')
        self.assertEqual(len(material['now']['messages']), 10)
        self.assertEqual(material['now']['latest_from'], 'other')
        self.assertIn('他说他要去北京工作', material['now']['my_lines'])
        self.assertNotIn('真的假的', material['now']['my_lines'])

    def test_tone_examples_come_from_before_the_current_stretch(self):
        samples = _material(self.state, '')['my_tone_examples']
        self.assertTrue(samples)
        self.assertTrue(all(s.startswith('早上的话') for s in samples))
        self.assertNotIn('my_short_message_examples', _material(self.state, ''))

    def test_full_chat_kept_with_readable_time(self):
        material = _material(self.state, '')
        self.assertEqual(len(material['earlier']), 30)
        self.assertEqual(material['earlier'][-1]['text'], '早上的话29')
        self.assertEqual(material['now']['messages'][0]['text'], '你听说老周要跳槽了吗')
        self.assertNotIn('id', material['earlier'][0])      # 编号只有翻记录找依据时才用得上
        self.assertNotIn('messages', material['chat'])
        self.assertEqual(material['chat']['relationship'], '朋友')
        messages = material['earlier']
        self.assertNotIn('timestamp', messages[0])
        self.assertRegex(messages[0]['t'], r'^\d\d-\d\d \d\d:\d\d$')
        self.assertEqual(material['background'], '合成背景')
        # 原 state 不被改写：判断请求仍拿到原始消息。
        self.assertIn('timestamp', self.state['chat']['messages'][0])


class EchoTests(unittest.TestCase):
    recent = ['他说他要去北京工作', '听说翻倍', '你也想走啊']

    def test_near_copy_is_echo(self):
        self.assertTrue(is_echo('他说他要去北京工作了', self.recent))
        self.assertTrue(is_echo('听说翻倍！', self.recent))

    def test_moving_forward_is_not_echo(self):
        self.assertFalse(is_echo('哪有 我就嘴上说说 你呢最近还好吗', self.recent))
        self.assertFalse(is_echo('那他啥时候走 要不要给他送个行', self.recent))

    def test_drop_keeps_originals_when_almost_all_echo(self):
        state = {'chat': {'messages': [{'from': 'me', 'text': t} for t in self.recent]}}
        only_echo = ['他说他要去北京工作了', '听说翻倍！', '那他啥时候走']
        self.assertEqual(drop_echoes(only_echo, state), only_echo)
        mixed = ['他说他要去北京工作了', '那他啥时候走', '哪有 我就嘴上说说']
        self.assertEqual(drop_echoes(mixed, state), ['那他啥时候走', '哪有 我就嘴上说说'])

    def test_empty_state(self):
        self.assertEqual(drop_echoes(['好呀', '可以'], {'chat': {'messages': []}}), ['好呀', '可以'])


class DraftRequestTests(unittest.TestCase):
    def test_request_carries_now_and_echoes_are_removed(self):
        seen = []

        def fake(route, payload, timeout=0, **kwargs):
            seen.append(json.loads(payload['messages'][-1]['content']))
            value = {'candidates': ['他说他要去北京工作', '哪有 我就嘴上说说', '你要是走了我请你吃饭',
                                    '我才不走 这边挺好', '翻倍谁不心动 但我懒'], 'topics': {}, 'memory': []}
            return {'choices': [{'message': {'content': json.dumps(value, ensure_ascii=False)}}]}

        state = {'chat': {'relationship': '朋友', 'messages': week_rows(), 'latest_from': 'other'}}
        with patch('core.draft.post_json', fake):
            candidates = draft_bundle(Route('http://127.0.0.1:9/v1', 'synthetic', 'test', 'chat'), state, timeout=5).candidates
        self.assertEqual(list(seen[0])[-1], 'now')
        self.assertNotIn('他说他要去北京工作', candidates)
        self.assertEqual(len(candidates), 4)

    def test_prompt_and_ranking_ask_to_move_forward(self):
        self.assertIn('now.my_lines', SYSTEM_PROMPT)
        self.assertIn('"said"', SYSTEM_PROMPT)
        self.assertIn('都不放进这五条', SYSTEM_PROMPT)
        self.assertIn('几句拼起来说都算重复', SYSTEM_PROMPT)
        self.assertIn('不能编造我看过、做过、听说过、答应过的事', SYSTEM_PROMPT)
        self.assertIn('只学语气', SYSTEM_PROMPT)
        question = build_rank_question(['a', 'b'])
        self.assertIn('moves the conversation forward', question['best_reply']['instructions'])


class AngleTests(unittest.TestCase):
    """五条是五条不同的路：每条带上走法的名字，并先说清对方这句的意思。"""
    def bundle(self, value):
        with patch('core.draft.post_json', lambda *a, **k: {'choices': [{'message': {'content': json.dumps(value, ensure_ascii=False)}}]}):
            return draft_bundle(Route('http://127.0.0.1:9/v1', 'synthetic', 'test', 'chat'),
                                {'chat': {'messages': [row(0, 'other', '周六去不去', BASE)]}}, timeout=5)

    def test_angles_and_reading_travel_with_the_replies(self):
        result = self.bundle({'read': {'said': ['约周六'], 'say': '约你周六出门。', 'move': '先给准话'},
                              'candidates': [{'angle': '先答应', 'text': '去'}, {'angle': '「换时间」', 'text': '晚一点行不'},
                                             {'angle': '婉拒', 'text': '这周不方便'}]})
        self.assertEqual(result.candidates, ['去', '晚一点行不', '这周不方便'])
        self.assertEqual(result.angles, {'去': '先答应', '晚一点行不': '换时间', '这周不方便': '婉拒'})
        self.assertEqual(result.read, {'say': '约你周六出门', 'move': '先给准话'})

    def test_plain_strings_still_work_without_angles(self):
        result = self.bundle({'candidates': ['去', '晚一点行不', '这周不方便']})
        self.assertEqual((len(result.candidates), result.angles, result.read), (3, {}, {}))

    def test_near_duplicates_inside_one_batch_are_removed(self):
        result = self.bundle({'candidates': ['那我六点直接过去', '六点直接过去', '晚一点行不', '这周不方便', '就咱俩吗']})
        self.assertEqual(len(result.candidates), 4)

    def test_redo_is_its_own_field_and_cannot_be_cut_off_by_a_long_style(self):
        state = {'chat': {'messages': [row(0, 'other', '在吗', BASE)]}}
        material = _material(state, '风' * 9000, {'ask': '更短一点', 'last': ['好呀']})
        self.assertEqual(material['redo'], {'ask': '更短一点', 'last': ['好呀']})
        self.assertEqual(list(material)[-1], 'now')


if __name__ == '__main__':
    unittest.main()
