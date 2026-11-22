"""Preprocessing snapshot before full-frame alignment; for comparison only."""

class PreviousPreprocessing:

    def _crop_center_square(self, frame):
        """
        Cắt khung hình vuông ở chính giữa để bảo toàn tỉ lệ 1:1,
        tránh làm bẹp ngang cơ thể và biến dạng ngón tay khi camera là 16:9 hoặc 4:3.
        """
        import cv2
        h, w = frame.shape[:2]
        min_dim = min(h, w)
        sy = (h - min_dim) // 2
        sx = (w - min_dim) // 2
        cropped = frame[sy:sy + min_dim, sx:sx + min_dim]
        return cv2.resize(cropped, (360, 360), interpolation=cv2.INTER_AREA)

    def _interpolate_hands(self, frames_kp):
        """
        Nội suy các frame bị mất dấu bàn tay để chuỗi chuyển động liên tục,
        tránh việc tọa độ nhảy về 0 làm vỡ vector vận tốc kp_vel.
        """
        import numpy as np
        if len(frames_kp) == 0:
            return frames_kp

        kp_out = frames_kp.copy()
        T = len(kp_out)

        # 2 bàn tay: Left hand (285:348) và Right hand (348:411)
        for (start_idx, end_idx) in [(285, 348), (348, 411)]:
            hand_slice = kp_out[:, start_idx:end_idx]
            has_hand = (np.abs(hand_slice).sum(axis=-1) > 0)
            valid_indices = np.where(has_hand)[0]

            if len(valid_indices) == 0 or len(valid_indices) == T:
                continue

            for t in range(T):
                if not has_hand[t]:
                    prev_candidates = valid_indices[valid_indices < t]
                    next_candidates = valid_indices[valid_indices > t]

                    if len(prev_candidates) > 0 and len(next_candidates) > 0:
                        prev_idx = prev_candidates[-1]
                        next_idx = next_candidates[0]
                        # Nếu khoảng trống mất tay <= 15 frames (~0.5s), nội suy tuyến tính
                        if (next_idx - prev_idx) <= 15:
                            alpha = (t - prev_idx) / (next_idx - prev_idx)
                            kp_out[t, start_idx:end_idx] = (1 - alpha) * kp_out[prev_idx, start_idx:end_idx] + alpha * kp_out[next_idx, start_idx:end_idx]
                    elif len(prev_candidates) > 0:
                        prev_idx = prev_candidates[-1]
                        if (t - prev_idx) <= 8:
                            kp_out[t, start_idx:end_idx] = kp_out[prev_idx, start_idx:end_idx]
                    elif len(next_candidates) > 0:
                        next_idx = next_candidates[0]
                        if (next_idx - t) <= 8:
                            kp_out[t, start_idx:end_idx] = kp_out[next_idx, start_idx:end_idx]

        return kp_out

    def _smooth_landmarks(self, frames_kp, alpha: float = 0.65):
        """
        Làm mượt nhẹ (EMA) các landmark liên tiếp có giá trị khác 0
        để giảm nhiễu rung tọa độ khi quay webcam trong điều kiện thiếu sáng.
        """
        import numpy as np
        if len(frames_kp) < 3:
            return frames_kp

        smoothed = frames_kp.copy()
        for t in range(1, len(smoothed)):
            cur = smoothed[t]
            prev = smoothed[t - 1]
            valid = (cur != 0.0) & (prev != 0.0)
            smoothed[t] = np.where(valid, alpha * cur + (1.0 - alpha) * prev, cur)
        return smoothed
