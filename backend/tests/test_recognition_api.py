"""HTTP contracts for consent and separation of intended text from model output."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import json

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
import main
import trial_store


class RecognitionAPITests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.prediction = dict(
            is_recognized=True, recognition_status="recognized", fallback_message=None,
            translation="Tôi bị ho.", gloss_sequence=["TÔI", "HO"], confidence=.8,
            diagnostics={"model_ran": True}, extracted_frames=[[0.] * 411] * 8)

    def test_without_consent_does_not_persist(self):
        with patch.object(main.ai_engine, "predict_video", return_value=self.prediction), patch.object(main, "save_trial") as save:
            response = self.client.post("/api/recognize", files={"video": ("SENT102.mp4", b"fixture", "video/mp4")},
                                        data={"expected_text": "Tôi bị đau bụng."})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["translation"], "Tôi bị ho.")
        self.assertIsNone(response.json()["trial_id"])
        save.assert_not_called()

    def test_consented_record_keeps_distinct_reference_and_prediction(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(trial_store, "TRIAL_ROOT", Path(tmp)), patch.object(
                main.ai_engine, "predict_video", return_value=self.prediction) as predict, patch.object(
                main.gemini_client, "generate_json", side_effect=AssertionError("No external service in inference")):
            response = self.client.post("/api/recognize", files={"video": ("SENT102.mp4", b"fixture", "video/mp4")},
                                        data={"save_recording": "true", "expected_text": "Tôi bị đau bụng.",
                                              "signer_id": "P01", "trial_split": "evaluation"})
            self.assertEqual(response.status_code, 200)
            record = json.loads((Path(tmp)/response.json()["trial_id"]/"result.json").read_text())
            self.assertEqual(record["expected_text"], "Tôi bị đau bụng.")
            self.assertEqual(record["translation"], "Tôi bị ho.")
            self.assertEqual(predict.call_args.kwargs, {"original_filename": "SENT102.mp4"})
            self.assertGreater(record["processing_ms"], 0)
            self.assertTrue((Path(tmp)/record["trial_id"]/"video.mp4").exists())

    def test_reject_incomplete_consent_metadata_before_inference(self):
        with patch.object(main.ai_engine, "predict_video") as predict:
            response = self.client.post("/api/recognize", files={"video": ("t.mp4", b"x", "video/mp4")},
                                        data={"save_recording": "true"})
            self.assertEqual(response.status_code, 400)
            predict.assert_not_called()

    def test_save_failure_keeps_prediction_and_reports_error(self):
        with patch.object(main.ai_engine, "predict_video", return_value=self.prediction), patch.object(
                main, "save_trial", side_effect=OSError("disk")):
            response = self.client.post("/api/recognize", files={"video": ("t.webm", b"x", "video/webm")},
                                        data={"save_recording": "true", "expected_text": "Tôi bị đau bụng.",
                                              "signer_id": "P01", "trial_split": "evaluation"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["translation"], "Tôi bị ho.")
            self.assertTrue(response.json()["trial_save_error"])


if __name__ == "__main__":
    unittest.main()
