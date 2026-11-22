"""Regressions for single-recording hallucinations and gloss fragmentation."""
import sys
from pathlib import Path
import unittest
from unittest.mock import Mock

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ai_engine import VSLInferenceEngine
from gloss_decoder import collapse


class RecognitionRegressions(unittest.TestCase):
    def setUp(self):
        self.engine = VSLInferenceEngine.__new__(VSLInferenceEngine)
        self.engine.is_ready = True
        self.engine.cfg = {"data": {"max_seq_len": 300}}
        self.engine.norm_version = 2
        self.engine.model = Mock()

    def test_one_recording_decoded_once(self):
        result = {"translation": "Tôi bị đau bụng.", "gloss_sequence": ["TÔI", "BỤNG-ĐAU"]}
        self.engine._predict_single_window = Mock(return_value=result)
        frames = np.zeros((240, 411), np.float32)
        self.assertIs(self.engine.predict_keypoints(frames), result)
        self.engine._predict_single_window.assert_called_once()

    def test_long_or_invalid_sequence_does_not_decode(self):
        self.engine._predict_single_window = Mock()
        for frames in (np.zeros((301, 411)), np.zeros((10, 410)), np.full((10, 411), np.nan)):
            self.assertFalse(self.engine.predict_keypoints(frames)["is_recognized"])
        self.engine._predict_single_window.assert_not_called()

    def test_missing_hands_not_sent_to_model(self):
        frames = np.ones((60, 411), np.float32)
        frames[:, 285:] = 0
        frames[:10, 348:] = 0.5
        result = self.engine._predict_single_window(frames)
        self.assertEqual(result["recognition_status"], "hands_not_detected")
        self.assertEqual(result["translation"], "")
        self.engine.model.encode.assert_not_called()

    def test_missing_shoulders_not_sent_to_model(self):
        frames = np.ones((60, 411), np.float32)
        frames[:, 27:33] = 0
        result = self.engine._predict_single_window(frames)
        self.assertFalse(result["is_recognized"])
        self.engine.model.encode.assert_not_called()

    def test_missing_face_is_rejected_before_decoding(self):
        frames = np.ones((60, 411), np.float32)
        frames[:, 27] = .35
        frames[:, 30] = .65
        frames[:, 75:285] = 0
        result = self.engine._predict_single_window(frames)
        self.assertFalse(result["is_recognized"])
        self.engine.model.encode.assert_not_called()

    def test_idle_edges_trim_without_removing_observed_hands(self):
        frames = np.zeros((260, 411), np.float32)
        frames[90:170] = .5
        self.engine._predict_single_window = Mock(return_value={"is_recognized": True})
        result = self.engine.predict_keypoints(frames)
        self.assertEqual(result["decode_info"]["input_frame_range"], [87, 173])
        observed = self.engine._predict_single_window.call_args.args[0]
        np.testing.assert_array_equal(observed[3:-3], frames[90:170])

    def test_stationary_valid_pose_does_not_generate_sentence(self):
        frames = np.ones((60, 411), np.float32)
        frames[:, 27] = .35
        frames[:, 30] = .65
        result = self.engine._predict_single_window(frames)
        self.assertEqual(result["recognition_status"], "no_movement")
        self.engine.model.encode.assert_not_called()

    def test_short_blank_gap_joins_same_label(self):
        ids = np.array([185] * 5 + [185] * 2 + [185] * 5 + [27] * 5)
        gaps = np.array([1.] * 5 + [9.] * 2 + [1.] * 10)
        self.assertEqual(collapse(ids, gaps, 4, 6, 5), [185, 27])

    def test_long_gap_preserves_repetition(self):
        ids = np.array([185] * 14)
        gaps = np.array([1.] * 5 + [9.] * 4 + [1.] * 5)
        self.assertEqual(collapse(ids, gaps, 4, 6, 5), [185, 185])

    def test_masked_coordinate_resampling_does_not_create_hands(self):
        frames = np.zeros((3, 411), np.float32)
        result = self.engine._resample_to_fps(frames, [0., 0.1, 0.2])
        self.assertTrue((result[:, 285:] == 0).all())


if __name__ == "__main__":
    unittest.main()
