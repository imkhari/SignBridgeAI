"""
ai_engine.py
------------
Module tích hợp suy luận mô hình AI (VSL Translation Engine).
Tự động phát hiện và nạp trọng số checkpoint_best.pt khi người dùng đưa vào hệ thống.
"""

import hashlib
import re
import logging
from pathlib import Path
from typing import Tuple, List, Optional

logger = logging.getLogger("ai_engine")
logger.setLevel(logging.INFO)

# Đường dẫn gốc
BASE_DIR = Path(__file__).resolve().parent.parent
AI_DIR = BASE_DIR / "AI"
CHECKPOINT_CANDIDATES = [
    BASE_DIR / "VSL_Checkpoints_v2" / "checkpoint_best.pt",
    BASE_DIR / "model" / "checkpoint_best.pt",
    BASE_DIR / "models" / "checkpoint_best.pt",
    AI_DIR / "checkpoints" / "checkpoint_best.pt",
    AI_DIR / "results" / "run_phase2" / "checkpoint_best.pt",
    AI_DIR / "checkpoint_best.pt",
    BASE_DIR / "checkpoint_best.pt",
]
OOD_BANK_CANDIDATES = [
    BASE_DIR / "model" / "ood_reference_bank.pt",
    BASE_DIR / "models" / "ood_reference_bank.pt",
    AI_DIR / "checkpoints" / "ood_reference_bank.pt",
]

CONFIG_PATH = AI_DIR / "source" / "config" / "config_phase2.yaml"
TRANS_VOCAB_PATH = AI_DIR / "data" / "trans_vocab.txt"
GLOSS_VOCAB_PATH = AI_DIR / "data" / "gloss_vocab.txt"
V2_CHECKPOINT_SHA256 = "12641204dd3ad99d4a874e2aadf770e23e5ace919401e39edb81a66798657774"
V2_GLOSS_SHA256 = "9e3254f0857f4f46852b89b52efac8bb36469dfc01f835f54f2c45358ce2df1c"


class VSLInferenceEngine:
    def __init__(self):
        self.model = None
        self.device = None
        self.trans_vocab = None
        self.gloss_vocab = None
        self.cfg = None
        self.checkpoint_path = None
        self.ood_bank_path = None
        self.ood_bank_feats = None
        self.ood_bank_trans = None
        self.is_ready = False
        
        self._check_and_load()

    def _find_checkpoint(self) -> Optional[Path]:
        for p in CHECKPOINT_CANDIDATES:
            if p.exists() and p.stat().st_size > 1000:
                return p
        return None

    def _find_ood_bank(self) -> Optional[Path]:
        for p in OOD_BANK_CANDIDATES:
            if p.exists() and p.stat().st_size > 1000:
                return p
        return None

    def _load_ood_bank(self) -> None:
        """Nạp Feature Bank tham chiếu (ood_reference_bank.pt) phục vụ kiểm định OOD."""
        bank_path = self._find_ood_bank()
        if not bank_path or self.device is None:
            return
        try:
            import torch
            import torch.nn.functional as F

            bank = torch.load(str(bank_path), map_location=self.device, weights_only=True)
            feats = bank.get("feats")
            trans = bank.get("trans")
            if feats is None or trans is None or len(feats) != len(trans):
                logger.warning(f"[AI Engine] File OOD bank không hợp lệ: {bank_path}")
                return

            bank_norm_ver = bank.get("norm_version")
            if bank_norm_ver is not None and bank_norm_ver != getattr(self, "norm_version", 2):
                logger.warning(
                    f"[AI Engine] OOD bank norm_version={bank_norm_ver} lệch với model norm_version={self.norm_version}, bỏ qua."
                )
                return

            self.ood_bank_feats = F.normalize(feats.float().to(self.device), dim=-1)
            self.ood_bank_trans = [self._normalize_clause_key(t) for t in trans]
            self.ood_bank_path = bank_path
            logger.info(f"[AI Engine] Đã nạp OOD Feature Bank ({len(self.ood_bank_trans)} mẫu) từ: {bank_path}")
        except Exception as exc:
            logger.warning(f"[AI Engine] Không thể nạp OOD Feature Bank: {exc}")
            self.ood_bank_feats = None
            self.ood_bank_trans = None
            self.ood_bank_path = None

    def _check_and_load(self):
        ckpt_path = self._find_checkpoint()
        if not ckpt_path:
            logger.info("[AI Engine] Chưa tìm thấy file checkpoint_best.pt. Hệ thống dùng chế độ dự phòng.")
            return

        try:
            import torch
            import yaml
            import sys

            # The recovered token order was tested with this specific pair of files.
            with ckpt_path.open("rb") as f:
                checkpoint_digest = hashlib.file_digest(f, "sha256").hexdigest()
            if ckpt_path == BASE_DIR / "VSL_Checkpoints_v2" / "checkpoint_best.pt":
                if checkpoint_digest != V2_CHECKPOINT_SHA256:
                    raise ValueError("Checkpoint V2 không khớp mã băm đã xác minh")
                translation_digest = hashlib.sha256(TRANS_VOCAB_PATH.read_bytes()).hexdigest()
                if translation_digest != "3a3bf96ae0202c8dd29a061deab8a21bd4ba7d668cd4ed18bb5bc5c82c01808e":
                    raise ValueError("Từ điển dịch V2 không khớp checkpoint")

            source_path = str(AI_DIR / "source")
            if source_path not in sys.path:
                sys.path.insert(0, source_path)

            from models.slt_model import SLTModel
            from utils.vocab import Vocab

            if not (TRANS_VOCAB_PATH.exists() and CONFIG_PATH.exists()):
                logger.warning("[AI Engine] Thiếu file config hoặc vocab.")
                return

            with open(CONFIG_PATH, encoding="utf-8") as f:
                self.cfg = yaml.safe_load(f)

            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
            self.trans_vocab = Vocab.load(str(TRANS_VOCAB_PATH))
            if checkpoint_digest == V2_CHECKPOINT_SHA256 and GLOSS_VOCAB_PATH.exists():
                gloss_digest = hashlib.sha256(GLOSS_VOCAB_PATH.read_bytes()).hexdigest()
                if gloss_digest == V2_GLOSS_SHA256:
                    self.gloss_vocab = Vocab.load(str(GLOSS_VOCAB_PATH))
                else:
                    logger.warning("Sai thứ tự hoặc nội dung từ điển gloss V2, tắt giải mã gloss.")

            logger.info(f"[AI Engine] Đang nạp trọng số từ: {ckpt_path} lên {self.device}...")
            ckpt = torch.load(str(ckpt_path), map_location=self.device, weights_only=True)
            model_state = ckpt.get("model_state", ckpt)

            # Tự động suy diễn kiến trúc từ checkpoint để tương thích mọi phiên bản train
            m_cfg = self.cfg["model"]
            d_model = model_state["input_proj.0.weight"].shape[0] if "input_proj.0.weight" in model_state else m_cfg["d_model"]
            input_dim = model_state["input_proj.0.weight"].shape[1] if "input_proj.0.weight" in model_state else self.cfg["data"]["input_dim"]
            gloss_vocab_size = model_state["ctc_head.weight"].shape[0] if "ctc_head.weight" in model_state else model_state["ctc_head.bias"].numel()
            trans_vocab_size = model_state["trans_head.weight"].shape[0] if "trans_head.weight" in model_state else len(self.trans_vocab)
            dim_feedforward = model_state["encoder.layers.0.linear1.weight"].shape[0] if "encoder.layers.0.linear1.weight" in model_state else m_cfg["dim_feedforward"]
            enc_layers = max([int(k.split(".")[2]) for k in model_state if k.startswith("encoder.layers.")] or [m_cfg["num_encoder_layers"] - 1]) + 1
            dec_layers = max([int(k.split(".")[2]) for k in model_state if k.startswith("decoder.layers.")] or [m_cfg["num_decoder_layers"] - 1]) + 1

            self.norm_version = ckpt.get("norm_version", 1 if gloss_vocab_size == 235 else 2)

            self.model = SLTModel(
                input_dim=input_dim,
                gloss_vocab_size=gloss_vocab_size,
                trans_vocab_size=trans_vocab_size,
                d_model=d_model,
                nhead=m_cfg["nhead"],
                num_encoder_layers=enc_layers,
                num_decoder_layers=dec_layers,
                dim_feedforward=dim_feedforward,
                dropout=m_cfg["dropout"],
                pad_idx=self.trans_vocab.pad_idx,
            ).to(self.device)

            if trans_vocab_size != len(self.trans_vocab) or (self.gloss_vocab and gloss_vocab_size != len(self.gloss_vocab)):
                raise ValueError("Vocab không khớp kích thước checkpoint")
            self.model.load_state_dict(model_state, strict=True)
            self.model.eval()

            self.checkpoint_path = ckpt_path
            self._load_ood_bank()
            self.is_ready = True
            logger.info(">>> [AI Engine] ĐÃ NẠP MÔ HÌNH THÀNH CÔNG VÀO HỆ THỐNG! <<<")

        except Exception as e:
            logger.warning(f"[AI Engine] Không thể khởi tạo mô hình PyTorch: {e}. Hệ thống sẽ dùng chế độ an toàn.")
            self.is_ready = False

    def _extract_ood_feature(self, memory):
        """Rút trích vector đặc trưng 3072 chiều (8 đoạn mean + 4 đoạn std) từ Encoder memory."""
        import torch
        import torch.nn.functional as F

        mem = memory[0]  # (T, d_model)
        t8 = torch.cat([c.mean(dim=0) for c in torch.tensor_split(mem, 8, dim=0)], dim=0)
        s4 = torch.cat([c.std(dim=0, unbiased=False) for c in torch.tensor_split(mem, 4, dim=0)], dim=0)
        feat = torch.cat([t8, s4], dim=0).float()
        return F.normalize(feat, dim=0)

    def _score_ood_bank(self, memory, top_k: int = 5) -> Optional[dict]:
        """So khớp vector Encoder với Feature Bank tham chiếu (Cosine Similarity)."""
        if self.ood_bank_feats is None or self.ood_bank_trans is None:
            return None
        import torch

        feat = self._extract_ood_feature(memory)
        if feat.shape[0] != self.ood_bank_feats.shape[1]:
            return None

        sims = torch.matmul(self.ood_bank_feats, feat)
        top_vals, top_idxs = torch.topk(sims, k=min(top_k, len(sims)))
        candidates: List[str] = []
        for idx in top_idxs.tolist():
            cand = self.ood_bank_trans[idx]
            if cand and cand not in candidates:
                candidates.append(cand)
        return {
            "max_sim": float(top_vals[0].item()),
            "top_mean_sim": float(top_vals.mean().item()),
            "top_candidates": candidates,
        }

    def _predict_single_window(self, frames_kp) -> dict:
        """
        Chạy suy luận 1 cửa sổ chuỗi keypoints (T, 411) qua mô hình PyTorch SLTModel.
        """
        import numpy as np
        import torch

        max_seq_len = int(self.cfg["data"]["max_seq_len"])
        T = min(len(frames_kp), max_seq_len)

        # 1. Kiểm tra độ dài tối thiểu của chuỗi
        if T < 8:
            return {
                "is_recognized": False,
                "recognition_status": "invalid_video",
                "fallback_message": "Thời lượng ghi hình quá ngắn (dưới 0.5 giây). Vui lòng thực hiện cử chỉ từ 2–5 giây.",
                "gloss_sequence": [],
                "translation": "",
                "confidence": 0.0,
            }

        # 2. Kiểm tra sự hiện diện của bàn tay trong khung hình (285:411 là Left + Right Hand)
        lhand = frames_kp[:T, 285:348]
        rhand = frames_kp[:T, 348:411]
        hand_present = (np.abs(lhand).sum(axis=-1) > 0) | (np.abs(rhand).sum(axis=-1) > 0)
        hand_ratio = float(hand_present.mean())
        hand_frames = int(hand_present.sum())

        if hand_ratio < 0.30 and hand_frames < 18:
            return {
                "is_recognized": False,
                "recognition_status": "hands_not_detected",
                "fallback_message": "Tay xuất hiện quá ít trong video. Hãy lùi camera để thấy đầu, thân và bàn tay trong suốt câu ký hiệu.",
                "gloss_sequence": [],
                "translation": "",
                "confidence": round(hand_ratio * 0.4, 2),
            }

        shoulders = frames_kp[:T].reshape(T, 137, 3)[:, [9, 10], :2]
        valid_shoulders = (shoulders != 0).any(axis=2).all(axis=1)
        valid_shoulders &= np.linalg.norm(shoulders[:, 0] - shoulders[:, 1], axis=1) > 0.05
        face_present = (frames_kp[:T, 75:285] != 0).any(axis=1)
        if valid_shoulders.mean() < 0.6 or face_present.mean() < 0.6:
            return {
                "is_recognized": False, "recognition_status": "invalid_video",
                "fallback_message": "Chưa thấy rõ mặt và hai vai trong phần lớn video. Hãy quay chính diện, đủ sáng và lùi camera.",
                "gloss_sequence": [], "translation": "", "confidence": 0.0,
            }

        # 3. Chuẩn hóa khung xương & tính vận tốc chuyển động tay (Hand Velocity)
        kp = self._normalize_skeleton(frames_kp[:T])
        kp_vel = np.zeros_like(kp)
        if T > 1:
            kp_vel[1:] = kp[1:] - kp[:-1]

        hand_vel = float(np.linalg.norm(kp_vel[:, 285:411], axis=-1).mean())
        if hand_vel < 0.02:
            return {
                "is_recognized": False,
                "recognition_status": "no_movement",
                "fallback_message": "Chưa phát hiện động tác ký hiệu rõ ràng. Vui lòng thực hiện lại cử chỉ tay.",
                "gloss_sequence": [],
                "translation": "",
                "confidence": 0.15,
            }

        kp_combined = np.concatenate([kp, kp_vel], axis=-1)
        src = torch.from_numpy(kp_combined).float().unsqueeze(0).to(self.device)
        src_mask = torch.zeros(1, T, dtype=torch.bool).to(self.device)

        with torch.no_grad():
            # 4. Giải mã CTC Gloss trực tiếp từ Visual Encoder (không bị nhiễu bởi Language Model)
            memory = self.model.encode(src, src_key_padding_mask=src_mask)
            glosses = []
            raw_gloss_ids = []
            filtered_gloss_ids = []
            if self.gloss_vocab is not None:
                from gloss_decoder import collapse, gloss_candidates

                logits = self.model.ctc_head(memory)[0]
                raw_gloss_ids = logits.argmax(dim=-1).tolist()
                ids, gaps = gloss_candidates(logits, self.gloss_vocab)
                cfg = self.cfg["gloss_decoder"]
                sequence = collapse(ids, gaps, self.gloss_vocab.blank_idx,
                                    cfg["blank_penalty"], cfg["min_frames"])
                filtered_gloss_ids = sequence
                glosses = self.gloss_vocab.decode(sequence)

            # 5. Giải mã câu dịch kèm xác suất Softmax thực tế của từng từ
            preds, batch_probs = self.model.greedy_decode(
                src, src_mask,
                bos_idx=self.trans_vocab.bos_idx,
                eos_idx=self.trans_vocab.eos_idx,
                max_len=self.cfg.get("evaluation", {}).get("max_decode_len", 30),
                return_probs=True,
            )

            # 5b. Kiểm định phân phối đặc trưng bằng OOD Feature Bank
            ood_info = self._score_ood_bank(memory, top_k=5)

        token_probs = batch_probs[0] if batch_probs else []
        avg_prob = float(np.mean(token_probs)) if token_probs else 0.0
        hyp = self.trans_vocab.decode(preds[0].tolist())
        hyp_norm = self._normalize_clause_key(" ".join(hyp))
        ood_sim = ood_info["max_sim"] if ood_info else None
        ood_matches = ood_info["top_candidates"][:3] if ood_info else []

        decode_info = {
            "model_ran": True,
            "raw_gloss_frame_ids": raw_gloss_ids,
            "filtered_gloss_ids": filtered_gloss_ids,
            "translation_token_ids": preds[0].tolist(),
            "translation_token_probabilities": token_probs,
            "candidate_translation": re.sub(r"\s+([.?!,])", r"\1", " ".join(hyp)).strip(),
            "candidate_glosses": glosses,
        }

        # 6. Chặn Out-of-Vocabulary: kết hợp Softmax + Feature Bank để chống tự tin ảo
        if avg_prob < 0.38:
            conf = round(avg_prob, 2)
            return {
                "decode_info": decode_info,
                "is_recognized": False,
                "recognition_status": "out_of_vocabulary",
                "fallback_message": "Cử chỉ chưa khớp với bộ từ điển của mô hình. Vui lòng thực hiện lại rõ ràng hơn hoặc sử dụng công cụ hỗ trợ bên dưới.",
                "gloss_sequence": [],
                "translation": "",
                "confidence": conf,
                "ood_similarity": round(ood_sim, 3) if ood_sim is not None else None,
                "ood_top_matches": ood_matches,
            }

        if ood_info is not None:
            in_top_bank = bool(hyp_norm and hyp_norm in ood_info["top_candidates"])
            logger.info(
                f"[AI Engine] OOD check: ood_sim={ood_sim:.3f}, avg_prob={avg_prob:.3f}, "
                f"in_top5={in_top_bank}, hyp='{hyp_norm}', top1='{ood_matches[0] if ood_matches else ''}'"
            )
            # Ngưỡng cân bằng cho webcam thực tế:
            # - Chặn cứng khi vector lệch hẳn khỏi phân phối mẫu chuẩn (< 0.64)
            # - Hoặc ở vùng ranh giới (< 0.70) mà câu Decoder không khớp Top-5 láng giềng trong bank
            if ood_sim < 0.64 or (ood_sim < 0.70 and not in_top_bank):
                conf = round(min(avg_prob, ood_sim * 0.8), 3)
                return {
                "decode_info": decode_info,
                    "is_recognized": False,
                    "recognition_status": "out_of_vocabulary",
                    "fallback_message": "Cử chỉ nằm ngoài phạm vi bộ câu y tế đã học hoặc chưa đủ độ tương đồng. Vui lòng thử lại rõ ràng hơn hoặc dùng bảng chọn bên dưới.",
                    "gloss_sequence": [],
                    "translation": "",
                    "confidence": conf,
                    "ood_similarity": round(ood_sim, 3),
                    "ood_top_matches": ood_matches,
                }

        # Keep the translation score on the decoder scale; blank correction is for gloss IDs only.
        confidence = round(avg_prob, 3)

        # Nới lỏng ngưỡng chấp nhận từ 0.58 xuống 0.40
        if confidence < 0.40:
            return {
                "decode_info": decode_info,
                "is_recognized": False,
                "recognition_status": "low_confidence",
                "fallback_message": f"Mức độ tin cậy nhận diện thấp ({int(confidence * 100)}%). Bạn có thể làm lại hoặc dùng sơ đồ chỉ điểm bên dưới.",
                "gloss_sequence": glosses,
                "translation": "",
                "confidence": confidence,
                "ood_similarity": round(ood_sim, 3) if ood_sim is not None else None,
                "ood_top_matches": ood_matches,
            }

        translation = re.sub(r"\s+([.?!,])", r"\1", " ".join(hyp)).strip().capitalize()
        words = [w for w in hyp if w not in [".", "?", ",", "!"]]

        # 8. Chống ảo giác tự động điền nốt câu (Incomplete Gesture & Hallucination Guard)
        PRONOUN_STARTERS = {"TÔI", "BẠN", "BÁC-SĨ", "ANH", "CHỊ", "CÔ", "CHÚ", "EM", "CHÚNG-TÔI", "NGƯỜI"}

        # Trường hợp A: Người dùng mới chỉ làm 1 cử chỉ đại từ mở đầu (ví dụ: chỉ mới làm TÔI rồi đứng im)
        if len(glosses) == 1 and glosses[0] in PRONOUN_STARTERS:
            starter = glosses[0]
            return {
                "decode_info": decode_info,
                "is_recognized": False,
                "recognition_status": "low_confidence",
                "fallback_message": f"Hệ thống mới ghi nhận cử chỉ mở đầu: [{starter}]. Vui lòng tiếp tục thực hiện triệu chứng hoặc nhu cầu khám của bạn.",
                "gloss_sequence": glosses,
                "translation": f"{starter.capitalize()}...",
                "confidence": 0.45,
            }

        # Trường hợp B: CTC chỉ thấy 1 động tác đơn lẻ bất kỳ, nhưng Decoder lại tự biên tự diễn câu dài >= 4 từ
        # Ngoại trừ các từ vị từ triệu chứng y tế hoàn chỉnh trong VSL (BỤNG-ĐAU, ĐẦU-ĐAU, NGỰC-ĐAU, CHÓNG-MẶT...)
        MEDICAL_PREDICATES = {
            "BỤNG-ĐAU", "ĐAU-BỤNG", "ĐẦU-ĐAU", "NGỰC-ĐAU", "ĐAU-NGỰC",
            "CHÓNG-MẶT", "KHÓ-THỞ", "THỞ-KHÓ", "SỐT", "BUỒN-NÔN", "NÔN", "HO"
        }
        if len(glosses) == 1 and len(words) >= 4 and glosses[0] not in MEDICAL_PREDICATES:
            single_word = glosses[0]
            return {
                "decode_info": decode_info,
                "is_recognized": False,
                "recognition_status": "low_confidence",
                "fallback_message": f"Cử chỉ chưa trọn vẹn (mới nhận diện được: [{single_word}]). Vui lòng thực hiện đầy đủ câu cử chỉ của bạn.",
                "gloss_sequence": glosses,
                "translation": f"{single_word.capitalize()}...",
                "confidence": 0.42,
            }

        return {
                "decode_info": decode_info,
            "is_recognized": True,
            "recognition_status": "recognized",
            "fallback_message": None,
            "gloss_sequence": glosses,
            "translation": translation,
            "confidence": confidence,
            "ood_similarity": round(ood_sim, 3) if ood_sim is not None else None,
            "ood_top_matches": ood_matches,
        }

    def predict_keypoints(self, frames_kp) -> dict:
        """Mỗi lượt ghi hình được giải mã thành một câu để người dùng xác nhận."""
        import numpy as np

        invalid = {
            "is_recognized": False, "recognition_status": "invalid_video",
            "fallback_message": "Không thể phân tích dữ liệu cử chỉ. Vui lòng quay lại.",
            "gloss_sequence": [], "translation": "", "confidence": 0.0,
        }
        if not self.is_ready:
            return invalid
        frames_kp = np.asarray(frames_kp, dtype=np.float32)
        if frames_kp.ndim != 2 or frames_kp.shape[1] != 411 or not np.isfinite(frames_kp).all():
            return invalid
        if len(frames_kp) > int(self.cfg["data"]["max_seq_len"]):
            return {**invalid, "fallback_message":
                    "Video dài hơn 10 giây. Hãy quay một câu ngắn rồi dùng nút Quay thêm ý nếu cần."}
        input_start, input_end = 0, len(frames_kp)
        hand_present = (frames_kp[:, 285:] != 0).any(axis=1)
        indices = np.flatnonzero(hand_present)
        if len(indices) >= 24 and hand_present.mean() < 0.5:
            input_start, input_end = max(0, int(indices[0]) - 3), min(len(frames_kp), int(indices[-1]) + 4)
            frames_kp = frames_kp[input_start:input_end]
        try:
            result = self._predict_single_window(frames_kp)
            result.setdefault("decode_info", {"model_ran": False})["input_frame_range"] = [input_start, input_end]
            return result
        except Exception:
            logger.exception("[AI Engine] Lỗi suy luận")
            return invalid

    @staticmethod
    def _normalize_clause_key(text: str) -> str:
        return re.sub(r"\s+", " ", re.sub(r"[.?!,;]+", " ", text.lower())).strip()

    def predict_video(self, video_path: str, original_filename: Optional[str] = None) -> dict:
        """
        Dự đoán từ file video với cơ chế kiểm định an toàn y tế (Safety & OOD Filtering).
        """
        try:
            frames_kp = self._extract_keypoints(video_path)
            res = self.predict_keypoints(frames_kp)

            # Đính kèm toàn bộ chuỗi khung xương thu nhận & chỉ số chuyển động thực tế
            import numpy as np
            T = len(frames_kp)
            lhand = frames_kp[:, 285:348]
            rhand = frames_kp[:, 348:411]
            hand_present = (np.abs(lhand).sum(axis=-1) > 0) | (np.abs(rhand).sum(axis=-1) > 0)
            hand_ratio = float(hand_present.mean()) if T > 0 else 0.0

            kp_vel = np.zeros_like(frames_kp)
            if T > 1:
                kp_vel[1:] = frames_kp[1:] - frames_kp[:-1]
            hand_vel = float(np.linalg.norm(kp_vel[:, 285:411], axis=-1).mean()) if T > 1 else 0.0

            res["extracted_frames"] = frames_kp.tolist()
            res["diagnostics"] = {
                **res.get("decode_info", {"model_ran": False}),
                "num_frames": T,
                "duration_seconds": round(T / 30.0, 1),
                "input_source": "observed_landmarks",
                "confidence_calibrated": False,
                "preprocessing": "vslgh_full_frame_360_norm_v2_velocity_30fps",
                "face_ratio": round(float((frames_kp[:, 75:285] != 0).any(axis=1).mean()) * 100, 1) if T else 0.0,
                "shoulder_ratio": round(float((frames_kp[:, [27, 30]] != 0).all(axis=1).mean()) * 100, 1) if T else 0.0,
                "hand_ratio": round(hand_ratio * 100, 1),
                "hand_velocity": round(hand_vel, 3),
                "has_left_hand": bool(np.abs(lhand).sum() > 0),
                "has_right_hand": bool(np.abs(rhand).sum() > 0),
                "clauses": res.get("clauses"),
                "ood_similarity": res.get("ood_similarity"),
                "ood_top_matches": res.get("ood_top_matches"),
            }
            return res
        except Exception as e:
            logger.error(f"[AI Engine] Không thể trích xuất keypoints từ video: {e}")
            return {
                "is_recognized": False,
                "recognition_status": "invalid_video",
                "fallback_message": "Không thể đọc khung hình từ video. Vui lòng thử lại.",
                "gloss_sequence": [],
                "translation": "",
                "confidence": 0.0,
            }

    def _resample_to_fps(self, frames_kp, timestamps_sec, target_fps: float = 30.0):
        """
        Chuẩn hóa chuỗi keypoint về đúng tốc độ 30 FPS theo thời gian thực
        để vector vận tốc kp_vel khớp với dữ liệu huấn luyện VSL-GH.
        Tránh nội suy giữa điểm 0 (mất dấu) và điểm có tọa độ thật.
        """
        import numpy as np
        T = len(frames_kp)
        if T < 2 or len(timestamps_sec) != T:
            return frames_kp

        ts = np.asarray(timestamps_sec, dtype=np.float64)
        duration = float(ts[-1] - ts[0])
        if duration <= 0.05:
            return frames_kp

        actual_fps = (T - 1) / duration
        if abs(actual_fps - target_fps) < 1.5:
            return frames_kp

        max_len = 900
        if self.cfg and "data" in self.cfg:
            max_len = max(int(self.cfg["data"].get("max_seq_len", 300)), 900)

        target_T = min(max(2, int(round(duration * target_fps)) + 1), max_len)
        t_new = np.linspace(ts[0], ts[-1], target_T)

        idx_hi = np.searchsorted(ts, t_new, side="right")
        idx_hi = np.clip(idx_hi, 1, T - 1)
        idx_lo = idx_hi - 1

        dt = np.maximum(ts[idx_hi] - ts[idx_lo], 1e-6)
        w = ((t_new - ts[idx_lo]) / dt).reshape(-1, 1)

        v_lo = frames_kp[idx_lo]
        v_hi = frames_kp[idx_hi]
        both_valid = (v_lo != 0.0) & (v_hi != 0.0)
        nearest = np.where(w < 0.5, v_lo, v_hi)
        linear = (1.0 - w) * v_lo + w * v_hi
        return np.where(both_valid, linear, nearest).astype(np.float32)

    def _extract_keypoints(self, video_path: str):
        import cv2
        import numpy as np
        import mediapipe as mp_lib

        POSE_LANDMARKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28]
        FACE_LANDMARKS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14, 87, 178, 88, 33, 7, 163, 144, 145, 153, 362, 382, 381, 380, 374, 373, 46, 53, 52, 65, 55, 285, 295, 282, 283, 276, 168, 6, 197, 195, 5, 4, 1, 19, 94, 10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152]
        TOTAL_DIM = 411

        cap = cv2.VideoCapture(str(video_path))
        reported_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        fallback_fps = reported_fps if 1.0 <= reported_fps <= 120.0 else 30.0
        frames = []
        timestamps_sec = []
        with mp_lib.solutions.holistic.Holistic(
            static_image_mode=False,
            model_complexity=1,
            smooth_landmarks=True,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        ) as holistic:
            while cap.isOpened():
                ret, frame = cap.read()
                if not ret: break

                pos_msec = float(cap.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
                timestamps_sec.append(pos_msec / 1000.0)

                # VSL-GH extracts the full image resized to 360 x 360.
                rgb = cv2.cvtColor(cv2.resize(frame, (360, 360)), cv2.COLOR_BGR2RGB)
                res = holistic.process(rgb)
                vec = np.zeros(TOTAL_DIM, dtype=np.float32)
                idx = 0
                if res.pose_landmarks:
                    for li in POSE_LANDMARKS:
                        vec[idx:idx+3] = [res.pose_landmarks.landmark[li].x, res.pose_landmarks.landmark[li].y, res.pose_landmarks.landmark[li].z]
                        idx += 3
                else: idx += 75
                if res.face_landmarks:
                    for li in FACE_LANDMARKS:
                        vec[idx:idx+3] = [res.face_landmarks.landmark[li].x, res.face_landmarks.landmark[li].y, res.face_landmarks.landmark[li].z]
                        idx += 3
                else: idx += 210
                if res.left_hand_landmarks:
                    for li in range(21):
                        vec[idx:idx+3] = [res.left_hand_landmarks.landmark[li].x, res.left_hand_landmarks.landmark[li].y, res.left_hand_landmarks.landmark[li].z]
                        idx += 3
                else: idx += 63
                if res.right_hand_landmarks:
                    for li in range(21):
                        vec[idx:idx+3] = [res.right_hand_landmarks.landmark[li].x, res.right_hand_landmarks.landmark[li].y, res.right_hand_landmarks.landmark[li].z]
                        idx += 3
                frames.append(vec)
        cap.release()

        raw_arr = np.asarray(frames, dtype=np.float32).reshape(-1, TOTAL_DIM)

        # Kiểm tra tính hợp lệ của timestamp; nếu webm không ghi POS_MSEC thì dùng fallback_fps
        ts_arr = np.asarray(timestamps_sec, dtype=np.float64)
        valid_ts = (
            len(ts_arr) >= 2
            and np.all(np.diff(ts_arr) > 0)
            and (ts_arr[-1] - ts_arr[0]) > 0.05
        )
        if not valid_ts:
            ts_arr = np.arange(len(raw_arr), dtype=np.float64) / fallback_fps

        kp_30fps = self._resample_to_fps(raw_arr, ts_arr, target_fps=30.0)
        return kp_30fps

    def _normalize_skeleton(self, kp):
        import numpy as np
        kp = kp.copy()
        T = len(kp)
        if getattr(self, "norm_version", 2) == 1:
            LS_X, LS_Y = 11*3, 11*3+1
            RS_X, RS_Y = 12*3, 12*3+1
        else:
            LS_X, LS_Y = 9*3, 9*3+1
            RS_X, RS_Y = 10*3, 10*3+1
        ls_x, ls_y = kp[:, LS_X], kp[:, LS_Y]
        rs_x, rs_y = kp[:, RS_X], kp[:, RS_Y]
        cx = ((ls_x + rs_x) / 2).reshape(T, 1)
        cy = ((ls_y + rs_y) / 2).reshape(T, 1)
        scale = (np.sqrt((rs_x - ls_x)**2 + (rs_y - ls_y)**2) + 1e-6).reshape(T, 1)
        det_x, det_y = (kp[:, 0::3] != 0), (kp[:, 1::3] != 0)
        kp[:, 0::3] = np.where(det_x, (kp[:, 0::3] - cx) / scale, 0.0)
        kp[:, 1::3] = np.where(det_y, (kp[:, 1::3] - cy) / scale, 0.0)
        kp[:, 2::3] /= scale
        return kp


# Singleton Engine
ai_engine = VSLInferenceEngine()

