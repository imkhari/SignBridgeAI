"""Consent, atomic persistence, and evaluation denominator regressions."""
from pathlib import Path
import json
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "evaluation"))
import trial_store
from evaluate_trials import summarize


class TrialStoreTests(unittest.TestCase):
    def test_storage_and_all_attempts_in_denominator(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(trial_store, "TRIAL_ROOT", Path(tmp)):
            accepted = dict(is_recognized=True, translation="Tôi bị đau bụng.", gloss_sequence=["TÔI", "BỤNG-ĐAU"],
                            recognition_status="recognized", extracted_frames=np.zeros((8, 411)).tolist())
            tid = trial_store.save_trial(b"video-one", ".webm", accepted, "Tôi bị đau bụng.", "P01", "evaluation")
            saved = json.loads((Path(tmp)/tid/"result.json").read_text())
            self.assertTrue(saved["consent"])
            self.assertEqual(saved["expected_text"], "Tôi bị đau bụng.")
            self.assertEqual(np.load(Path(tmp)/tid/"landmarks.npy").shape, (8, 411))
            rejected = {**accepted, "is_recognized": False, "translation": "", "recognition_status": "low_confidence"}
            trial_store.save_trial(b"video-two", ".mp4", rejected, "Tôi bị đau bụng.", "P01", "evaluation")
            report = summarize(Path(tmp))
            self.assertEqual(report["sentences"][0]["exact_per_attempt"], .5)
            self.assertEqual(report["sentences"][0]["rejected"], 1)
            self.assertFalse(list(Path(tmp).glob(".pending-*")))

    def test_no_unsafe_suffix_or_duplicate_split(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(trial_store, "TRIAL_ROOT", Path(tmp)):
            result = dict(is_recognized=False, translation="", recognition_status="invalid_video")
            trial_store.save_trial(b"same", "../../bad", result, "Test.", "P01", "evaluation")
            trial_store.save_trial(b"same", ".mp4", result, "Test.", "P02", "calibration")
            self.assertTrue(list(Path(tmp).glob("*/video.video")))
            with self.assertRaises(ValueError):
                summarize(Path(tmp))

    def test_failure_leaves_no_partial_trial(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(trial_store, "TRIAL_ROOT", Path(tmp)):
            with patch.object(trial_store.os, "replace", side_effect=OSError("disk")):
                with self.assertRaises(OSError):
                    trial_store.save_trial(b"v", ".webm", {}, "Test", "P01", "evaluation")
            self.assertFalse(list(Path(tmp).iterdir()))


if __name__ == "__main__":
    unittest.main()
