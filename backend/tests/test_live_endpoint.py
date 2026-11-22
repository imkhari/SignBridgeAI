from pathlib import Path
from types import SimpleNamespace
import sys
import unittest
import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from live_endpoint import rest_evidence, lexical_evidence


class EndpointEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.raw = np.full((60, 411), .5, dtype=np.float32)
        self.raw[:, 27], self.raw[:, 30] = .35, .65
        self.raw[:, 285:348] = 0  # Only the signing hand is needed.
        self.ts = np.arange(60) / 30

    def test_tracked_rest_is_eligible_without_open_fingers_or_full_body(self):
        result = rest_evidence(self.raw, self.ts)
        self.assertTrue(result['tail_tracking_ok'])
        self.assertGreaterEqual(result['idle_seconds'], 1.2)

    def test_moving_fingers_are_not_rest(self):
        self.raw[:, 351] += np.linspace(0, .15, 60)
        result = rest_evidence(self.raw, self.ts)
        self.assertTrue(result['tail_tracking_ok'])
        self.assertEqual(result['idle_seconds'], 0.)

    def test_missing_hand_is_not_rest_even_if_other_hand_remains(self):
        self.raw[:, 285:348] = .5
        self.raw[-10:, 348:] = 0
        result = rest_evidence(self.raw, self.ts)
        self.assertFalse(result['tail_tracking_ok'])
        self.assertEqual(result['idle_seconds'], 0.)

    def test_brief_hand_loss_restarts_the_rest_window(self):
        self.raw[-15, 348:] = 0
        self.assertFalse(rest_evidence(self.raw, self.ts)['tail_tracking_ok'])

    def test_large_camera_frame_gap_is_not_rest(self):
        self.ts[-1] += .3
        self.assertEqual(rest_evidence(self.raw, self.ts)['idle_seconds'], 0.)

    def test_ambiguous_lexical_scores_do_not_qualify(self):
        vocab = SimpleNamespace(token2idx={'Gloss': 6})
        logits = torch.zeros(10, 8)
        logits[:, 5], logits[:, 7] = 4., 3.4
        args = (np.full(10, 5), np.ones(10), [5], vocab, {'blank_penalty': 6, 'min_frames': 5})
        self.assertTrue(lexical_evidence(logits, *args))
        logits[:, 7] = 3.8
        self.assertFalse(lexical_evidence(logits, *args))
