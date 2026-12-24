import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from PySide6.QtWidgets import QApplication
from core import engine
from desk.controller import Controller

APP = QApplication.instance() or QApplication([])
ANSWERS = {"true_intent": {"type": "choice", "choice": "request_action", "confidence": .9},
           "should_reply_now": {"type": "binary", "noul": .8}}


class EngineReuseTests(unittest.TestCase):
    def test_previous_answers_skip_the_judgment_call(self):
        calls = []

        def ask(route, state, questions, timeout):
            calls.append(sorted(questions))
            return {"best_reply": {"choice": "reply_b", "probabilities": {}}}, {}, []

        messages = [{"side": "other", "text": "今晚有空吗"}]
        with patch.object(engine, "resolve_decision", return_value=object()), \
             patch.object(engine, "resolve_reply", return_value=object()), \
             patch.object(engine, "_ask", side_effect=ask), \
             patch.object(engine, "draft_bundle", return_value=(["好呀", "可以"], {}, {}, [])):
            result = engine.analyze(messages, {"context_limit": 10}, previous={"answers": ANSWERS})
        self.assertEqual(calls, [["best_reply"]])          # 只有排序，没有重新判断
        self.assertEqual(result["best_index"], 1)
        self.assertEqual(result["answers"], ANSWERS)


class ControllerRegenerateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        native = patch("desk.capture_service.CaptureService")
        native.start()
        self.addCleanup(native.stop)
        self.ctrl = Controller(Path(self.temp.name) / "data")
        self.addCleanup(self.ctrl.close)
        self.ctrl.store.secrets["api_key"] = "synthetic"
        self.ctrl.store.config["context_days"] = 0
        self.ctrl.sessions["s"] = {"id": "s", "title": "合成联系人", "source": "manual",
                                   "messages": [{"id": "1", "side": "other", "text": "今晚有空吗"}]}
        self.ctrl.current_id = "s"

    def submitted(self, params):
        captured = {}

        class Future:
            def add_done_callback(self, fn):
                pass

        def submit(kind, payload):
            captured.update(kind=kind, payload=payload)
            return Future()

        with patch.object(self.ctrl.models, "submit", side_effect=submit):
            self.ctrl.handle("regenerate_replies", params)
        self.ctrl.inflight = None
        return captured

    def test_unchanged_conversation_reuses_judgment_and_avoids_last_batch(self):
        self.ctrl.results["s"] = {"answers": ANSWERS, "candidates": [{"text": "好呀"}, {"text": "可以"}]}
        self.ctrl.result_fingerprints["s"] = self.ctrl.fingerprint(self.ctrl.sessions["s"])
        captured = self.submitted({"session_id": "s", "instruction": "更短一点"})
        payload = captured["payload"]
        self.assertEqual(payload["previous"], {"answers": ANSWERS})
        self.assertEqual(payload["config"]["redo"], {"ask": "更短一点", "last": ["好呀", "可以"]})
        self.assertFalse(payload["config"]["recall"])       # 换一批不重翻一周
        self.assertNotIn("s", self.ctrl.regen_requests)

    def test_changed_conversation_runs_full_analysis(self):
        self.ctrl.results["s"] = {"answers": ANSWERS, "candidates": [{"text": "好呀"}]}
        self.ctrl.result_fingerprints["s"] = "stale"
        payload = self.submitted({"session_id": "s"})["payload"]
        self.assertNotIn("previous", payload)
        self.assertEqual(payload["config"]["redo"], {"ask": "", "last": ["好呀"]})


class StagedControllerTests(ControllerRegenerateTests):
    """半成品先上屏、旧的一次不能盖住新的一次、翻记录按需跑。"""
    def start(self, params=None, method="analyze"):
        jobs = []

        class Future:
            def add_done_callback(self, fn):
                pass

        def submit(kind, payload):
            jobs.append((Future(), payload))
            return jobs[-1][0]

        with patch.object(self.ctrl.models, "submit", side_effect=submit):
            self.ctrl.handle(method, params or {"session_id": "s"})
        return jobs

    def print(self):
        return self.ctrl.fingerprint(self.ctrl.sessions["s"])

    def test_replies_show_before_the_rest_is_ready(self):
        self.start()
        serial = self.ctrl.inflight[1]
        self.ctrl._on_partial("s", serial, self.print(), {"risk": 1, "partial": True})
        self.ctrl._on_partial("s", serial, self.print(), {"candidates": [{"text": "去"}], "partial": True})
        shown = self.ctrl.snapshot()
        self.assertEqual((shown["analysis"]["risk"], shown["analysis"]["candidates"][0]["text"]), (1, "去"))
        self.assertEqual(shown["analysis_session"], "s")
        self.ctrl._on_analysis("s", self.ctrl.revision, self.print(), {"candidates": [{"text": "去"}]}, None, serial)
        self.assertNotIn("partial", self.ctrl.results["s"])
        self.assertIsNone(self.ctrl.snapshot()["analysis_session"])

    def test_old_replies_stay_until_new_ones_arrive(self):
        self.ctrl.results["s"] = {"candidates": [{"text": "旧的"}]}
        self.start()
        self.ctrl._on_partial("s", self.ctrl.inflight[1], self.print(), {"risk": 1})
        self.assertEqual(self.ctrl.results["s"]["candidates"][0]["text"], "旧的")

    def test_replies_already_shown_survive_a_later_failure(self):
        self.start()
        serial = self.ctrl.inflight[1]
        self.ctrl._on_partial("s", serial, self.print(), {"candidates": [{"text": "去"}], "partial": True})
        self.ctrl._on_analysis("s", self.ctrl.revision, self.print(), None, "超时", serial)
        self.assertEqual(self.ctrl.results["s"]["candidates"][0]["text"], "去")
        self.assertNotIn("partial", self.ctrl.results["s"])

    def test_a_new_request_replaces_the_running_one_and_its_late_result_is_ignored(self):
        first = self.start()[0][0]
        old = self.ctrl.inflight[1]
        with patch.object(self.ctrl.models, "cancel") as cancel:
            self.start({"session_id": "s", "instruction": "更短"}, "regenerate_replies")
        cancel.assert_called_once_with(first)
        self.assertNotEqual(self.ctrl.inflight[1], old)
        self.ctrl._on_analysis("s", self.ctrl.revision, self.print(), {"candidates": [{"text": "过期"}]}, None, old)
        self.assertNotIn("s", self.ctrl.results)
        self.assertIsNotNone(self.ctrl.inflight)

    def test_same_request_twice_does_not_start_over(self):
        self.start()
        self.assertEqual(self.start(), [])

    def test_unattended_reply_is_never_interrupted(self):
        self.ctrl.inflight, self.ctrl.auto_running_trigger = ("other", 9), {"session_id": "other"}
        self.ctrl._yield_to_user()
        self.assertEqual(self.ctrl.inflight, ("other", 9))
        self.ctrl.auto_running_trigger = None

    def test_week_is_reread_only_after_enough_new_messages(self):
        self.assertTrue(self.start()[0][1]["config"]["recall"])
        topics = {"missed": [{"title": "看展"}]}
        self.ctrl._on_analysis("s", self.ctrl.revision, self.print(), {"candidates": [], "topics": topics, "topics_fresh": True}, None, self.ctrl.inflight[1])
        self.ctrl.sessions["s"]["messages"].append({"id": "2", "side": "other", "text": "在吗"})
        self.assertFalse(self.start()[0][1]["config"]["recall"])
        self.ctrl._on_analysis("s", self.ctrl.revision, self.print(), {"candidates": [], "topics": {}}, None, self.ctrl.inflight[1])
        self.assertEqual(self.ctrl.results["s"]["topics"], topics)      # 没重翻的那次沿用上次的话题
        self.ctrl.sessions["s"]["messages"] += [{"id": f"n{i}", "side": "other", "text": "x"} for i in range(12)]
        self.assertTrue(self.ctrl._recall_due("s", self.ctrl.sessions["s"]))


class BridgePatchTests(unittest.TestCase):
    def test_only_changed_parts_are_sent_and_a_full_read_resets_it(self):
        from desk.bridge import Bridge
        from PySide6.QtCore import QObject, Signal

        class Fake(QObject):
            stateChanged = Signal(dict); toast = Signal(str, str); workAgentProgress = Signal(str, str)
            def handle(self, method, params): return {"config": 1, "current_session": None}
        fake = Fake(); bridge = Bridge(fake); events = []
        bridge.event.connect(lambda raw: events.append(json.loads(raw)["data"]))
        fake.stateChanged.emit({"config": 1, "status": "a"})
        fake.stateChanged.emit({"config": 1, "status": "b"})
        fake.stateChanged.emit({"config": 1, "status": "b"})
        bridge.request(json.dumps({"id": 1, "method": "bootstrap"}))
        fake.stateChanged.emit({"config": 1, "status": "b"})
        self.assertEqual(events, [{"config": 1, "status": "a"}, {"status": "b"}, {"config": 1, "status": "b"}])


if __name__ == "__main__":
    unittest.main()
