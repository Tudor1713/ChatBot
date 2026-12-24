import json,sys,threading,time
from pathlib import Path
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src'))
from core.client import ProviderError
from core.engine import analyze,_answers
from core.focus import focus_state,tail
from core.questions import judge_questions
from test_engine import decisions

class WeekEngineTests(unittest.TestCase):
    def test_full_week_reaches_model_and_all_five_are_ranked(self):
        now=time.time()
        rows=[{'id':f'm{i}','side':'me' if i%2 else 'other','text':f'合成{i}','timestamp':now-i} for i in range(410)]
        seen=[]
        def draft(route,payload,timeout=0,**kwargs):
            material=json.loads(payload['messages'][-1]['content']);seen.append(material)
            value={'candidates':[f'回复{i}' for i in range(5)],'topics':{k:[{'title':'话题','opener':'聊聊这个？','reason':'前文提过','evidence_ids':['m2']}] for k in ('missed','their','mine')}}
            return {'choices':[{'message':{'content':json.dumps(value)}}]}
        def judge(route,payload,timeout=0):
            seen.append(payload['state']);return decisions(payload)
        cfg={'base_url':'http://127.0.0.1:9999/v1','model_name':'synthetic','api_key':'test', 'context_days':7,'my_interests':'摄影','recall':True}
        with patch('core.draft.post_json',draft),patch('core.recall.post_json',draft),patch('core.engine.post_json',judge):
            result=analyze(rows,cfg,context_meta={'days':7,'complete':True,'message_count':410})
        self.assertEqual(len(result['candidates']),5)
        self.assertEqual(len(result['topics']),3)
        self.assertEqual(result['best_index'],1)
        recalled=[s for s in seen if 'known' in s];drafted=[s for s in seen if 'now' in s];judged=[s for s in seen if 'chat' in s and 'now' not in s]
        # 翻一周的那一步读到全部 410 条；起草和判断只带最近一段，篇幅有上限。
        self.assertEqual([len(s['messages']) for s in recalled],[410])
        self.assertEqual(recalled[0]['my_interests'],'摄影')
        self.assertTrue(all(24<=len(s['earlier'])+len(s['now']['messages'])<=410 for s in drafted))
        self.assertTrue(judged and all(8<=len(s['chat']['messages'])<410 for s in judged))
        self.assertTrue(all(s['chat']['messages'][-1]['text']=='合成409' for s in judged))
        self.assertEqual(result['context_window']['message_count'],410)
        self.assertEqual(result['topics']['their'][0]['evidence'][0]['text'],'合成2')
        self.assertTrue(result['topics_fresh'])

class StagedDeliveryTests(unittest.TestCase):
    """先好先交：回复不等判断，排序不等判断，翻记录不拖任何人。"""
    def run_with(self, slow):
        gate=threading.Event(); order=[]
        def draft(route,payload,timeout=0,**kw):
            value={'read':{'say':'约你','move':'给准话'},'candidates':[{'angle':'先答应','text':'去'},{'angle':'婉拒','text':'这周不方便'}]}
            return {'choices':[{'message':{'content':json.dumps(value)}}]}
        def judge(route,payload,timeout=0):
            if slow in payload['questions']: gate.wait(5)
            return decisions(payload)
        def partial(value):
            order.append(value)
            if value.get('best_index') is not None: gate.set()      # 排好序才放行慢的那一步
        cfg={'base_url':'http://127.0.0.1:9999/v1','model_name':'synthetic','api_key':'test'}
        with patch('core.draft.post_json',draft),patch('core.engine.post_json',judge):
            result=analyze([{'id':'1','side':'other','text':'周六去不去'}],cfg,on_partial=partial)
        return result,order

    def test_replies_are_delivered_while_the_judgment_is_still_running(self):
        result,order=self.run_with('danger_level')
        self.assertIn('candidates',order[0]);self.assertIn('read',order[0]);self.assertNotIn('risk',order[0])
        self.assertIsNone(order[0]['best_index'])
        self.assertIsNotNone(order[1]['best_index']);self.assertNotIn('risk',order[1])
        self.assertIn('risk',order[2])
        self.assertEqual([c['angle'] for c in result['candidates']],['先答应','婉拒'])
        self.assertEqual(result['read']['say'],'约你')
        self.assertNotIn('partial',result)

    def test_reason_and_flags_come_from_the_ranking(self):
        def ask(route,state,questions,timeout):
            if 'best_reply' not in questions: raise ProviderError('x')
            self.assertTrue(questions['best_reply']['explain'])
            return _answers({'answers':{'best_reply':{'type':'choice','choice':'reply_b','why':'先给准话。','flags':{'reply_a':'没依据','reply_z':'x'}}}},questions)
        with patch('core.engine._ask',side_effect=ask),patch('core.engine.draft_bundle',return_value=(['去','不方便'],{},{},[])):
            result=analyze([{'id':'1','side':'other','text':'去不去'}],{'base_url':'http://127.0.0.1:9999/v1','model_name':'synthetic','api_key':'test'})
        self.assertEqual(result['best_index'],1)
        self.assertEqual((result['candidates'][1]['reason'],result['candidates'][0]['flag'],result['candidates'][1]['flag']),('先给准话','没依据',''))

class FocusTests(unittest.TestCase):
    def test_tail_keeps_whole_recent_messages_and_a_minimum(self):
        rows=[{'text':'字'*76} for _ in range(50)]
        self.assertEqual(len(tail(rows,1000)),10)
        self.assertEqual(len(tail(rows,100)),8)
        self.assertEqual(tail([],100),[])

    def test_original_state_is_not_modified(self):
        state={'chat':{'messages':[{'id':'1','from':'me','text':'a','timestamp':1764000000.0}]},'background':'b','my_interests':'c'}
        focused=focus_state(state,6000)
        self.assertEqual(set(focused),{'chat','background'})
        self.assertIn('t',focused['chat']['messages'][0]);self.assertIn('timestamp',state['chat']['messages'][0])

class BriefQuestionTests(unittest.TestCase):
    def test_brief_questions_keep_every_key_and_option(self):
        full,brief=judge_questions(),judge_questions(brief=True)
        self.assertEqual(set(full),set(brief))
        for key in full:
            self.assertEqual(full[key]['type'],brief[key]['type'])
            if full[key]['type']=='choice':self.assertEqual(set(full[key]['criteria']),set(brief[key]['criteria']))
            if full[key]['type']=='score':self.assertEqual(len(full[key]['criteria']),len(brief[key]['criteria']))

if __name__=='__main__':unittest.main()
