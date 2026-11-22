"""Incremental CTC must not run the translation decoder or use intended text."""
from pathlib import Path
import json
import sys
import unittest
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ai_engine import ai_engine
from live_gloss import recognize_prefix, translate_glosses
from main import app

ROOT = Path(__file__).resolve().parents[2]


class LiveGlossTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import torch
        torch.set_num_threads(2)
        cls.raw = np.load(ROOT / "AI/data/keypoints/SENT102_S01_R01_F.npy")

    def test_partial_emits_gloss_before_recording_finishes_without_text(self):
        with patch.object(ai_engine.model, "greedy_decode", side_effect=AssertionError("No video-to-text decoder in live mode")):
            partial = recognize_prefix(ai_engine, self.raw[:24].tolist(), (np.arange(24)/30).tolist())
            self.assertIn("TÔI", partial["gloss_sequence"])
            self.assertEqual(partial["translation"], "")
            self.assertFalse(partial["final"])
            complete = recognize_prefix(ai_engine, self.raw.tolist(), (np.arange(len(self.raw))/30).tolist(), final=True)
            self.assertEqual(complete["gloss_sequence"], ["TÔI", "BỤNG-ĐAU"])
            self.assertEqual(complete["translation"], "Tôi bị đau bụng.")
            self.assertEqual(complete["translation_source"], "exact_gloss_reference")

    def test_real_model_candidate_waits_for_tracked_rest(self):
        moving = recognize_prefix(ai_engine, self.raw.tolist(), (np.arange(len(self.raw))/30).tolist())
        self.assertTrue(moving["candidate_complete"])
        self.assertFalse(moving["endpoint_ready"])
        held = np.concatenate([self.raw, np.repeat(self.raw[-1:], 40, axis=0)])
        times = (np.arange(len(held))/30).tolist()
        resting = recognize_prefix(ai_engine, held.tolist(), times)
        self.assertEqual(resting["gloss_sequence"], ["TÔI", "BỤNG-ĐAU"])
        self.assertTrue(resting["endpoint_ready"])
        self.assertEqual(resting["translation"], "")
        held[-10:, 285:] = 0
        lost = recognize_prefix(ai_engine, held.tolist(), times)
        self.assertFalse(lost["endpoint_ready"])

    def test_auto_lock_is_checked_again_against_the_frozen_coordinates(self):
        times = (np.arange(len(self.raw))/30).tolist()
        final = recognize_prefix(ai_engine, self.raw.tolist(), times, final=True,
            locked_glosses=["TÔI", "BỤNG-ĐAU"])
        self.assertTrue(final["is_recognized"])
        changed = recognize_prefix(ai_engine, self.raw.tolist(), times, final=True,
            locked_glosses=["TÔI", "CHỜ"])
        self.assertFalse(changed["is_recognized"])
        self.assertEqual(changed["translation"], "")

    def test_timeout_keeps_gloss_but_does_not_confirm_a_sentence(self):
        prediction = dict(gloss_sequence=["TÔI", "BỤNG-ĐAU"], translation="Tôi bị đau bụng.",
            is_recognized=True, recognition_status="recognized", fallback_message=None,
            confidence=.8, model_ran=True, hand_ratio=100.)
        packet = dict(frames=self.raw.tolist(), timestamps=(np.arange(len(self.raw))/30).tolist(), stop_reason="timeout")
        with patch("main.recognize_prefix", return_value=prediction):
            response = TestClient(app).post("/api/recognize", files={
                "video": ("live.webm", b"test", "video/webm"),
                "live_landmarks": ("landmarks.json", json.dumps(packet), "application/json")})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertFalse(response.json()["is_recognized"])
        self.assertEqual(response.json()["translation"], "")
        self.assertEqual(response.json()["gloss_sequence"], ["TÔI", "BỤNG-ĐAU"])

    def test_unsupported_gloss_order_does_not_generate_a_sentence(self):
        self.assertIsNone(translate_glosses(["TÔI", "BỤNG-ĐAU", "CHỜ", "CHƯA-CÓ"]))

    def test_mixed_symptom_sequence_resolves_dominant_predicate(self):
        mixed = ["TÔI", "CHÓNG-MẶT", "CHÓNG-MẶT", "CHÓNG-MẶT", "CHÓNG-MẶT", "ĐẦU-ĐAU", "ĐẦU-ĐAU"]
        self.assertEqual(translate_glosses(mixed), "Tôi bị chóng mặt.")

    def test_bad_timestamps_and_coordinates_are_rejected(self):
        for frames, times in [([[0.] * 410] * 10, list(range(10))),
                              ([[0.] * 411] * 10, [1.] * 10),
                              ([[float("nan")] * 411] * 10, list(range(10)))]:
            with self.assertRaises(ValueError):
                recognize_prefix(ai_engine, frames, times)

    def test_blank_prefix_does_not_run_model(self):
        with patch.object(ai_engine.model, "encode", side_effect=AssertionError("Missing hands")):
            result = recognize_prefix(ai_engine, np.zeros((30, 411)).tolist(), (np.arange(30)/30).tolist())
            self.assertFalse(result["model_ran"])
            self.assertFalse(result["gloss_sequence"])

    def test_nine_second_landmark_upload_can_exceed_one_mb(self):
        frames = np.full((180, 411), 0.1234567890123456).tolist()
        packet = json.dumps({"frames": frames, "timestamps": (np.arange(180)/20).tolist()})
        self.assertGreater(len(packet), 1024 * 1024)
        prediction = dict(gloss_sequence=[], translation="", is_recognized=False,
            recognition_status="no_movement", fallback_message="Đang chờ động tác.",
            confidence=0., model_ran=False, hand_ratio=100.)
        with patch("main.recognize_prefix", return_value=prediction) as infer:
            response = TestClient(app).post("/api/recognize", files={
                "video": ("live.webm", b"test", "video/webm"),
                "live_landmarks": ("landmarks.json", packet, "application/json")})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(infer.call_args.args[1]), 180)
        self.assertTrue(infer.call_args.kwargs["final"])

    def test_http_partial_and_final_are_separate_stages(self):
        client = TestClient(app)
        times = (np.arange(len(self.raw))/30).tolist()
        response = client.post("/api/gloss-prefix", json={"frames": self.raw[:24].tolist(), "timestamps": times[:24]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["translation"], "")
        with (patch.object(ai_engine.model, "greedy_decode", side_effect=AssertionError("Must translate only from gloss")),
              patch.object(ai_engine, "predict_video", side_effect=AssertionError("No second video inference"))):
            response = client.post("/api/recognize",
                files={"video": ("SENT001.mp4", b"local test", "video/mp4")},
                data={"live_frames": json.dumps(self.raw.tolist()), "live_timestamps": json.dumps(times),
                      "expected_text": "Tôi muốn đăng ký khám sức khỏe."})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["translation"], "Tôi bị đau bụng.")
        self.assertEqual(response.json()["gloss_sequence"], ["TÔI", "BỤNG-ĐAU"])


if __name__ == "__main__":
    unittest.main()
