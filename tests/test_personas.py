"""内置「参考人物」卡片：内容约束、选择归一化、注入起草提示词、以及控制器 RPC。

全部离线：模型请求走 typed mock，不调用任何服务。
"""
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from core import personas
from core.draft import SYSTEM_PROMPT
from core.engine import analyze
from desk.store import Store


MESSAGES = [{"id": "m1", "side": "me", "text": "晚饭六点见"},
            {"id": "m2", "side": "other", "text": "好，老地方吗？", "sender": "小林"}]
CONFIG = {"base_url": "https://openrouter.ai/api/v1", "model_name": "typesafe/future-jev",
          "api_key": "test-secret-value", "context_limit": 10}


def decisions(payload):
    answers = {}
    for key, q in payload["questions"].items():
        if q["type"] == "noul":
            answers[key] = {"type": "noul", "noul": 0.8}
        elif q["type"] == "score":
            answers[key] = {"type": "score", "score": 2.0, "confidence": 0.7}
        else:
            options = list(q["criteria"])
            choice = "reply_b" if key == "best_reply" else options[0]
            answers[key] = {"type": "choice", "choice": choice, "confidence": 0.6,
                            "probabilities": {k: (0.8 if k == choice else 0.2 / (len(options) - 1)) for k in options}}
    return {"answers": answers}


def draft_response():
    return {"choices": [{"message": {"content": json.dumps(["对，六点老地方见", "嗯，还是老地方"], ensure_ascii=False)}}]}


class FakeResponse:
    def __init__(self, data):
        self.data = json.dumps(data).encode()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def read(self, n=-1):
        return self.data[:n] if n >= 0 else self.data


class FakeOpener:
    def __init__(self, callback):
        self.callback, self.requests = callback, []

    def open(self, request, timeout):
        payload = json.loads(request.data)
        self.requests.append((request, payload, timeout))
        return FakeResponse(self.callback(request, payload))


class PersonaLibraryTests(unittest.TestCase):
    def test_cards_are_attributed_and_bounded(self):
        ids = [item["id"] for item in personas.PERSONAS]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertIn("tongjincheng", ids)
        people = [item for item in personas.PERSONAS if item["group"] == "persona"]
        self.assertGreaterEqual(len(people), 6)          # 童锦程 + 至少 5 位人物
        self.assertIn("method", {item["group"] for item in personas.PERSONAS})
        for item in personas.PERSONAS:
            with self.subTest(card=item["id"]):
                self.assertTrue(item["source"]["url"].startswith("https://github.com/"))
                self.assertEqual(item["source"]["license"], "MIT")
                self.assertTrue(item["tagline"].strip())
                self.assertTrue(item["scenes"])
                for field in ("怎么看：", "怎么说：", "常见结构：", "别这样：", "照着这个味儿写"):
                    self.assertIn(field, item["prompt"])
                self.assertLessEqual(len(item["prompt"]), personas.MAX_CARD_CHARS)
                self.assertNotIn("http", item["prompt"])   # 卡片正文不带链接，出处放 source

    def test_normalize_keeps_known_ids_once_and_caps(self):
        self.assertEqual(personas.normalize(["tongjincheng", "nope", "tongjincheng", "renqing"]),
                         ["tongjincheng", "renqing"])
        self.assertEqual(personas.normalize("tongjincheng, renqing"), ["tongjincheng", "renqing"])
        self.assertEqual(personas.normalize("tongjincheng，renqing"), ["tongjincheng", "renqing"])
        self.assertEqual(personas.normalize(None), [])
        self.assertEqual(personas.normalize(["", 5, None]), [])
        every = [item["id"] for item in personas.PERSONAS]
        self.assertEqual(len(personas.normalize(every)), personas.MAX_SELECTED)

    def test_prompt_block_borrows_style_but_forbids_impersonation(self):
        block = personas.prompt_block(["tongjincheng", "renqing"])
        self.assertIn("童锦程", block)
        self.assertIn("人情世故", block)
        self.assertIn("不要自称", block)
        self.assertIn("以聊天记录为准", block)
        self.assertIn("【童锦程｜", block)
        self.assertEqual(personas.prompt_block([]), "")
        self.assertEqual(personas.prompt_block(["nope"]), "")

    def test_public_state_is_ui_ready(self):
        state = personas.public_state("renqing")
        self.assertEqual(state["selected"], ["renqing"])
        self.assertEqual(state["labels"], ["人情世故"])
        self.assertEqual(state["max"], personas.MAX_SELECTED)
        self.assertEqual([group["id"] for group in state["groups"]], ["persona", "method"])
        self.assertEqual(len(state["catalog"]), len(personas.PERSONAS))
        self.assertEqual(set(state["catalog"][0]), {"id", "name", "role", "group", "tagline", "scenes", "source", "prompt"})


class PersonaPromptTests(unittest.TestCase):
    def transport(self, callback):
        opener = FakeOpener(callback)
        patched = patch("core.client.urllib.request.build_opener", return_value=opener)
        patched.start()
        self.addCleanup(patched.stop)
        return opener

    def test_cards_travel_with_the_drafting_request_only(self):
        opener = self.transport(lambda r, p: decisions(p) if "questions" in p else draft_response())
        block = personas.prompt_block(["tongjincheng"])
        result = analyze(MESSAGES, {**CONFIG, "style": block})
        self.assertTrue(result["candidates"])
        generation = next(p for _, p, _ in opener.requests if "messages" in p)
        material = json.loads(generation["messages"][1]["content"])
        self.assertIn("【童锦程｜", material["writing_style"])
        judgment = next(p for _, p, _ in opener.requests if "questions" in p)
        self.assertNotIn("童锦程", json.dumps(judgment, ensure_ascii=False))

    def test_system_prompt_explains_the_cards(self):
        self.assertIn("参考以下N张卡片", SYSTEM_PROMPT)
        self.assertIn("不要自称是他们", SYSTEM_PROMPT)

    def test_draft_failure_keeps_judgment_with_cards_selected(self):
        def callback(request, payload):
            if "messages" in payload:
                raise urllib.error.HTTPError(request.full_url, 401, "x", {}, io.BytesIO(b"x"))
            return decisions(payload)
        self.transport(callback)
        result = analyze(MESSAGES, {**CONFIG, "style": personas.prompt_block(["caikangyong"])})
        self.assertTrue(result["intent"])
        self.assertIn("候选生成失败", result["warning"])


class PersonaStoreTests(unittest.TestCase):
    def test_save_config_normalizes_ids(self):
        with tempfile.TemporaryDirectory() as temp:
            store = Store(Path(temp))
            saved = store.save_config({"base_url": "https://openrouter.ai/api/v1", "model_name": "m",
                                       "personas": "tongjincheng, bogus ,renqing"})
            self.assertEqual(saved["personas"], "tongjincheng,renqing")
            self.assertEqual(Store(Path(temp)).config["personas"], "tongjincheng,renqing")

    def test_set_personas_persists_without_touching_credentials(self):
        with tempfile.TemporaryDirectory() as temp:
            store = Store(Path(temp))
            store.set_personas(["hejiong", "unknown"])
            self.assertEqual(store.config["personas"], "hejiong")
            reloaded = json.loads((Path(temp) / "config.json").read_text(encoding="utf-8"))
            self.assertEqual(reloaded["personas"], "hejiong")
            store.set_personas([])
            self.assertEqual(store.config["personas"], "")


class PersonaControllerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        native = patch("desk.capture_service.CaptureService")
        native.start()
        self.addCleanup(native.stop)
        from PySide6.QtWidgets import QApplication
        self.app = QApplication.instance() or QApplication([])
        from desk.controller import Controller
        self.ctrl = Controller(Path(self.temp.name) / "data")
        self.addCleanup(self.ctrl.close)

    def test_snapshot_and_select_round_trip(self):
        self.assertEqual(self.ctrl.snapshot()["personas"], {"selected": [], "labels": [], "max": personas.MAX_SELECTED})
        result = self.ctrl.handle("personas_select", {"ids": ["tongjincheng", "lianai"]})
        self.assertEqual(result["selected"], ["tongjincheng", "lianai"])
        self.assertEqual(result["labels"], ["童锦程", "恋爱军师"])
        snapshot = self.ctrl.snapshot()
        self.assertEqual(snapshot["personas"]["labels"], ["童锦程", "恋爱军师"])
        self.assertEqual(snapshot["config"]["personas"], "tongjincheng,lianai")
        self.assertIn("【童锦程｜", self.ctrl._persona_text())
        self.ctrl.handle("personas_select", {"ids": []})
        self.assertEqual(self.ctrl._persona_text(), "")

    def test_too_many_cards_and_bad_payloads_are_refused(self):
        four = [item["id"] for item in personas.PERSONAS][:personas.MAX_SELECTED + 1]
        with self.assertRaisesRegex(ValueError, "最多同时参考"):
            self.ctrl.handle("personas_select", {"ids": four})
        with self.assertRaisesRegex(ValueError, "格式不正确"):
            self.ctrl.handle("personas_select", {"ids": "tongjincheng"})
        self.assertEqual(self.ctrl.store.config["personas"], "")

    def test_catalog_and_source_link(self):
        catalog = self.ctrl.handle("personas_catalog", {})
        self.assertEqual(len(catalog["catalog"]), len(personas.PERSONAS))
        self.assertEqual([group["label"] for group in catalog["groups"]], ["人物", "方法"])
        with self.assertRaisesRegex(ValueError, "没有这张卡片"):
            self.ctrl.handle("personas_source", {"id": "nope"})
        with patch("desk.controller.QDesktopServices.openUrl") as open_url:
            result = self.ctrl.handle("personas_source", {"id": "tongjincheng"})
        self.assertTrue(result["url"].startswith("https://github.com/hotcoffeeshake/"))
        self.assertTrue(open_url.called)


if __name__ == "__main__":
    unittest.main()
