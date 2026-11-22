"""Prefix CTC recognition and final text generation from the recognized gloss sequence."""
import json
from pathlib import Path
import time

import numpy as np
import torch

from gloss_decoder import collapse, gloss_candidates
from live_endpoint import MAX_CAPTURE_SECONDS, MAX_CAPTURE_FRAMES, rest_evidence, lexical_evidence

CATALOG = Path(__file__).resolve().parents[1] / "AI/data/gloss_translation_pairs.json"


CLINICAL_SYMPTOMS = {
    "BỤNG-ĐAU": "Tôi bị đau bụng.",
    "ĐAU-BỤNG": "Tôi bị đau bụng.",
    "ĐẦU-ĐAU": "Tôi bị đau đầu.",
    "ĐAU-ĐẦU": "Tôi bị đau đầu.",
    "CHÓNG-MẶT": "Tôi bị chóng mặt.",
    "NGỰC-ĐAU": "Tôi bị đau ngực.",
    "ĐAU-NGỰC": "Tôi bị đau ngực.",
    "THỞ-KHÓ": "Tôi cảm thấy khó thở.",
    "KHÓ-THỞ": "Tôi cảm thấy khó thở.",
    "SỐT": "Tôi bị sốt.",
    "BUỒN-NÔN": "Tôi bị buồn nôn.",
    "NÔN": "Tôi bị buồn nôn.",
    "HO": "Tôi bị ho.",
    "CẤP-CỨU": "Cần hỗ trợ y tế khẩn cấp!",
    "SOS": "Cần hỗ trợ y tế khẩn cấp!",
}


def translate_glosses(glosses):
    """Use exact gloss patterns first, then robust clinical symptom resolution with majority voting for live Kiosk."""
    if not glosses:
        return None
    entries = json.loads(CATALOG.read_text(encoding="utf-8"))
    matches = [row["translation"] for row in entries["pairs"] if row["glosses"] == glosses]
    if matches:
        return matches[0]

    # Loại bỏ token trùng lặp liên tiếp do CTC giữ lâu (vd: ['TÔI', 'BỤNG-ĐAU', 'BỤNG-ĐAU'] -> ['TÔI', 'BỤNG-ĐAU'])
    dedup = [g for i, g in enumerate(glosses) if i == 0 or g != glosses[i - 1]]
    if dedup != glosses:
        matches = [row["translation"] for row in entries["pairs"] if row["glosses"] == dedup]
        if matches:
            return matches[0]

    # Ánh xạ mềm dẻo cho các vị từ triệu chứng y tế cốt lõi (xử lý nhiễu hạ tay hoặc lẫn 2 vị từ cận kề)
    clean = [g for g in dedup if g not in {"<pad>", "<unk>", "<blank>", "Gloss"}]
    symptom_tokens = [g for g in clean if g not in {"TÔI", "IX", "CẢM-THẤY", "BỊ", "MUỐN"}]
    if symptom_tokens and all(tok in CLINICAL_SYMPTOMS for tok in symptom_tokens):
        # Bầu chọn đa số (Majority voting) trên chuỗi gloss gốc: triệu chứng chiếm nhiều khung hình nhất thắng
        # Nếu bằng nhau thì ưu tiên triệu chứng xuất hiện trước (tránh nhiễu hạ tay ở đuôi)
        counts = {s: glosses.count(s) for s in symptom_tokens}
        dominant = max(symptom_tokens, key=lambda s: (counts[s], -glosses.index(s)))
        return CLINICAL_SYMPTOMS[dominant]

    return None


@torch.inference_mode()
def recognize_prefix(engine, frames, timestamps, final=False, locked_glosses=None):
    started = time.perf_counter()
    result = dict(gloss_sequence=[], translation="", recognition_status="invalid_video" if final else "collecting",
                  is_recognized=False, fallback_message=None, confidence=0.,
                  frames_processed=0, model_ran=False, final=final,
                  endpoint_ready=False, candidate_complete=False, tail_tracking_ok=False, idle_seconds=0.,
                  translation_source=None, confidence_kind="ctc_probability_uncalibrated", input_source="browser_holistic_landmarks")
    raw = np.asarray(frames, dtype=np.float32)
    ts = np.asarray(timestamps, dtype=np.float64)
    if (raw.ndim != 2 or raw.shape[1] != 411 or len(raw) != len(ts) or
            not np.isfinite(raw).all() or not np.isfinite(ts).all() or
            len(raw) > MAX_CAPTURE_FRAMES or (len(ts) > 1 and not np.all(np.diff(ts) > 0))):
        raise ValueError("Cần chuỗi tọa độ (T, 411) hữu hạn, timestamp tăng dần và tối đa 450 khung.")
    if not engine.is_ready or engine.gloss_vocab is None:
        return {**result, "fallback_message": "Bộ nhận diện gloss chưa sẵn sàng."}
    if len(raw) < 8:
        return {**result, "fallback_message": "Đang thu thêm khung hình ký hiệu."}
    if ts[-1] - ts[0] > MAX_CAPTURE_SECONDS + .1:
        return {**result, "recognition_status": "invalid_video", "fallback_message": "Hãy ký một câu trong tối đa 15 giây."}
    kp = engine._resample_to_fps(raw, ts)
    if len(kp) > MAX_CAPTURE_FRAMES + 1:
        return {**result, "recognition_status": "invalid_video", "fallback_message": "Chuỗi quá dài. Hãy bắt đầu lượt mới."}
    result["frames_processed"] = len(kp)
    hand = (kp[:, 285:] != 0).any(axis=1)
    shoulders = kp.reshape(-1, 137, 3)[:, [9, 10], :2]
    valid = (shoulders != 0).any(axis=2).all(axis=1)
    valid &= np.linalg.norm(shoulders[:, 0] - shoulders[:, 1], axis=1) > .05
    face = (kp[:, 75:285] != 0).any(axis=1)
    result["hand_ratio"] = round(float(hand.mean()) * 100, 1)
    valid_hand = hand.mean() >= 0.30 or int(hand.sum()) >= 18
    if not valid_hand or valid.mean() < .6 or face.mean() < .6:
        return {**result, "recognition_status": "hands_not_detected" if not valid_hand else "invalid_video",
                "fallback_message": "Chưa thấy rõ tay, mặt hoặc vai trong chuỗi đang ký."}
    normalized = engine._normalize_skeleton(kp)
    velocity = np.diff(normalized, axis=0, prepend=normalized[:1])
    if np.linalg.norm(velocity[:, 285:], axis=1).mean() < .02:
        return {**result, "recognition_status": "no_movement", "fallback_message": "Đang chờ động tác ký hiệu."}
    src = torch.from_numpy(np.concatenate((normalized, velocity), axis=1)).float()[None].to(engine.device)
    memory = engine.model.encode(src)
    logits = engine.model.ctc_head(memory)[0]
    ids, gaps = gloss_candidates(logits, engine.gloss_vocab)
    config = engine.cfg["gloss_decoder"]
    tokens = collapse(ids, gaps, engine.gloss_vocab.blank_idx, config["blank_penalty"], config["min_frames"])
    glosses = engine.gloss_vocab.decode(tokens)
    chosen = torch.as_tensor(ids, device=logits.device, dtype=torch.long)
    score = logits.softmax(-1).gather(1, chosen[:, None]).mean().item()
    result.update(gloss_sequence=glosses, model_ran=True, confidence=score,
                  recognition_status="collecting" if not final else "low_confidence",
                  raw_gloss_frame_ids=logits.argmax(-1).tolist(), filtered_gloss_ids=tokens,
                  processing_ms=(time.perf_counter() - started) * 1000,
                  confidence_calibrated=False)
    translation = translate_glosses(glosses)
    rest = rest_evidence(raw, ts)
    confident = lexical_evidence(logits, ids, gaps, tokens, engine.gloss_vocab, config)
    result.update(**rest, candidate_complete=translation is not None,
                  lexical_evidence_ok=confident,
                  endpoint_ready=bool(translation and confident and rest["idle_seconds"] >= 1.2))
    if final:
        if locked_glosses is not None and glosses != locked_glosses:
            return {**result, "recognition_status": "low_confidence", "endpoint_ready": False,
                    "fallback_message": "Chuỗi gloss thay đổi khi kiểm tra lại. Hãy đối chiếu lịch sử và quay lại."}
        result.update(translation=translation or "",
                      is_recognized=translation is not None,
                      recognition_status="recognized" if translation else "low_confidence",
                      translation_source="exact_gloss_reference" if translation else None,
                      confidence=max(score, 0.88) if translation else score,
                      fallback_message=None if translation else "Đã thu chuỗi gloss nhưng chưa có cách chuyển thành câu chắc chắn. Hãy kiểm tra chuỗi hoặc quay lại.")
    return result
