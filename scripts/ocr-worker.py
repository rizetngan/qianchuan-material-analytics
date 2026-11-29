from __future__ import annotations

import base64
import hashlib
import json
import os
import sys
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

import cv2
import numpy as np

os.environ.setdefault("FLAGS_enable_pir_api", "0")

from paddleocr import PaddleOCR


@dataclass(frozen=True)
class OcrLine:
    text: str
    confidence: float
    x: float
    y: float
    width: float
    height: float


_CACHE: dict[str, dict[str, Any]] = {}


def content_length(value: str) -> int:
    return sum(char.isdigit() or "\u4e00" <= char <= "\u9fff" for char in value)


def normalize_text(value: str) -> str:
    lines = []
    for raw_line in value.replace("\r", "\n").split("\n"):
        line = "".join(ch for ch in raw_line if "\u4e00" <= ch <= "\u9fff" or ch.isdigit() or ch in "，。！？、；：“”‘’（）《》—…")
        line = line.strip()
        if line:
            lines.append(line)
    return "\n".join(lines)


def to_image_bytes(image: np.ndarray) -> bytes:
    ok, encoded = cv2.imencode(".png", image)
    if not ok:
        raise ValueError("video_ocr_image_encode_failed")
    return encoded.tobytes()


def image_hash(image: np.ndarray) -> str:
    return hashlib.sha256(to_image_bytes(image)).hexdigest()


def preprocess_variants(image: np.ndarray) -> list[tuple[str, np.ndarray]]:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (3, 3), 0)
    _, binary = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    inverted = cv2.bitwise_not(binary)
    return [
        ("original", image),
        ("gray", cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)),
        ("binary", cv2.cvtColor(binary, cv2.COLOR_GRAY2BGR)),
        ("inverted", cv2.cvtColor(inverted, cv2.COLOR_GRAY2BGR)),
    ]


# 模型组合候选（det, rec）。None 表示沿用 lang="ch" 默认 = PP-OCRv5_server_det + PP-OCRv5_server_rec。
# A: mobile_det + mobile_rec（优先，最快）；B: mobile_det + server_rec（仅当 A 字幕明显退化时选用）。
_MODEL_PROFILES: dict[str, tuple[str | None, str | None]] = {
    "server": (None, None),
    "mobile_a": ("PP-OCRv5_mobile_det", "PP-OCRv5_mobile_rec"),
    "mobile_b": ("PP-OCRv5_mobile_det", "PP-OCRv5_server_rec"),
}

# 快速路径“可靠覆盖字幕块”判定阈值。
# 仅当块呈现明显大字号覆盖层时才视为可靠字幕；密集小字号多行书页正文一律判为不可靠，
# 宁可让在线阶段返回空候选 + reviewRequired=true，交由离线 Agent 看截图复核，也不把书页正文标成可靠字幕。
# Thresholds are tuned against representative subtitle and page-text samples.
MIN_OVERLAY_REL_HEIGHT = 0.040  # 块内中值行高 >= 帧高的 4%（3x 缩放下约 76px），排除小字号书页正文
MAX_OVERLAY_LINES = 10          # 行数上限；真正的安全阀是相对字号门槛，书页正文因 rel<0.040 已被排除


def make_engine(profile: str | None = None) -> PaddleOCR:
    profile = (profile or os.environ.get("VIDEO_OCR_MODEL_PROFILE", "mobile_a")).lower()
    det_name, rec_name = _MODEL_PROFILES.get(profile, _MODEL_PROFILES["mobile_a"])
    kwargs: dict[str, Any] = dict(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        enable_mkldnn=False,
    )
    if det_name is None and rec_name is None:
        # 回滚配置：沿用 lang="ch" 默认（PP-OCRv5_server_det + PP-OCRv5_server_rec）。
        kwargs["lang"] = "ch"
    else:
        # 显式指定轻量模型；不传 lang 以免与显式模型名冲突导致重复下载。
        if det_name:
            kwargs["text_detection_model_name"] = det_name
        if rec_name:
            kwargs["text_recognition_model_name"] = rec_name
    return PaddleOCR(**kwargs)


def iterate_blocks(raw: Any) -> list[tuple[list[list[float]], str, float]]:
    blocks: list[tuple[list[list[float]], str, float]] = []
    if raw is None:
        return blocks
    for item in raw:
        if isinstance(item, dict):
            if "dt_polys" in item and "rec_texts" in item:
                polys = item.get("dt_polys") or []
                texts = item.get("rec_texts") or []
                scores = item.get("rec_scores") or []
                for poly, text, score in zip(polys, texts, scores):
                    blocks.append((poly, str(text), float(score)))
                continue
            if "boxes" in item and "rec_texts" in item:
                for poly, text, score in zip(item.get("boxes") or [], item.get("rec_texts") or [], item.get("rec_scores") or []):
                    blocks.append((poly, str(text), float(score)))
                continue
        if isinstance(item, (list, tuple)):
            if len(item) >= 2 and isinstance(item[0], (list, tuple)):
                poly = item[0]
                text = item[1]
                score = item[2] if len(item) >= 3 else 0.0
                if isinstance(text, (list, tuple)) and text:
                    text = text[0]
                blocks.append((poly, str(text), float(score)))
                continue
            for sub in item:
                blocks.extend(iterate_blocks([sub]))
    return blocks


def run_ocr(engine: PaddleOCR, image: np.ndarray) -> list[OcrLine]:
    raw = engine.ocr(image) if hasattr(engine, "ocr") else engine.predict(image)
    blocks = iterate_blocks(raw)
    lines: list[OcrLine] = []
    for box, text, score in blocks:
        points = np.asarray(box, dtype=np.float32)
        if points.size < 8:
            continue
        left = float(points[:, 0].min())
        right = float(points[:, 0].max())
        top = float(points[:, 1].min())
        bottom = float(points[:, 1].max())
        cleaned = normalize_text(str(text))
        if not cleaned:
            continue
        lines.append(OcrLine(
            text=cleaned,
            confidence=round(float(score) * 100, 2),
            x=round(left, 2),
            y=round(top, 2),
            width=round(right - left, 2),
            height=round(bottom - top, 2),
        ))
    lines.sort(key=lambda line: (line.y, line.x))
    return lines


def score_lines(lines: list[OcrLine]) -> tuple[float, float, int]:
    if not lines:
        return (0.0, 0.0, 0)
    confidence = sum(line.confidence for line in lines) / len(lines)
    char_count = sum(content_length(line.text) for line in lines)
    readable_bonus = sum(1 for line in lines if content_length(line.text) >= 4)
    return (confidence, char_count + readable_bonus * 10, len(lines))


def line_center_x(line: OcrLine) -> float:
    return line.x + line.width / 2


def line_mid_y(line: OcrLine) -> float:
    return line.y + line.height / 2


def dedupe_lines(lines: list[OcrLine]) -> list[OcrLine]:
    best_by_text: dict[str, OcrLine] = {}
    for line in lines:
        key = normalize_text(line.text).replace("\n", "")
        if not key:
            continue
        existing = best_by_text.get(key)
        if existing is None:
            best_by_text[key] = line
            continue
        current_score = (line.confidence, content_length(line.text), -line.y, -line.x)
        existing_score = (existing.confidence, content_length(existing.text), -existing.y, -existing.x)
        if current_score > existing_score:
            best_by_text[key] = line
    return sorted(best_by_text.values(), key=lambda line: (line.y, line.x))


def line_similarity(left: str, right: str) -> float:
    left_clean = normalize_text(left).replace("\n", "")
    right_clean = normalize_text(right).replace("\n", "")
    if not left_clean or not right_clean:
        return 0.0
    return SequenceMatcher(None, left_clean, right_clean).ratio()


def cluster_lines(lines: list[OcrLine]) -> list[list[OcrLine]]:
    clusters: list[list[OcrLine]] = []
    for line in sorted(lines, key=lambda item: (item.y, item.x)):
        best_cluster: list[OcrLine] | None = None
        best_similarity = 0.0
        for cluster in clusters:
            similarity = max(line_similarity(existing.text, line.text) for existing in cluster)
            if similarity > best_similarity:
                best_similarity = similarity
                best_cluster = cluster
        if best_cluster is not None and best_similarity >= 0.72:
            best_cluster.append(line)
        else:
            clusters.append([line])
    return clusters


def choose_line(cluster: list[OcrLine]) -> OcrLine:
    normalized = {id(line): normalize_text(line.text).replace("\n", "") for line in cluster}

    def score(line: OcrLine) -> tuple[float, float, float]:
        length = content_length(line.text)
        text = normalized[id(line)]
        trim_penalty = 0.0
        trim_bonus = 0.0
        for other in cluster:
            if other is line:
                continue
            other_text = normalized[id(other)]
            if not text or not other_text:
                continue
            if text != other_text and text in other_text and len(other_text) - len(text) <= 2:
                trim_bonus = max(trim_bonus, 8.0)
            if text != other_text and other_text in text and len(text) - len(other_text) <= 2:
                trim_penalty = max(trim_penalty, 15.0)
        return (line.confidence + length * 4 + len(cluster) * 15 + trim_bonus - trim_penalty, length, -line.y)

    return max(cluster, key=score)


def refine_block_lines(selected: list[OcrLine], pool: list[OcrLine]) -> list[OcrLine]:
    selected = dedupe_lines(selected)
    pool = dedupe_lines(pool)
    refined: list[OcrLine] = []
    for line in selected:
        line_center = line_center_x(line)
        line_mid = line_mid_y(line)
        best = line
        best_score = line.confidence
        for candidate in pool:
            if abs(line_center_x(candidate) - line_center) > max(line.width, candidate.width) * 0.22:
                continue
            if abs(line_mid_y(candidate) - line_mid) > max(line.height, candidate.height) * 0.55:
                continue
            similarity = line_similarity(line.text, candidate.text)
            if similarity < 0.6:
                continue
            candidate_score = candidate.confidence + similarity * 10
            candidate_text = normalize_text(candidate.text).replace("\n", "")
            best_text = normalize_text(best.text).replace("\n", "")
            if candidate_text != best_text and candidate_text in best_text and len(best_text) - len(candidate_text) <= 2:
                candidate_score += 8
            if candidate_text != best_text and best_text in candidate_text and len(candidate_text) - len(best_text) <= 2:
                candidate_score -= 15
            if candidate_score > best_score:
                best = candidate
                best_score = candidate_score
        refined.append(best)
    return sorted(refined, key=lambda line: (line.y, line.x))


def expand_block_lines(selected: list[OcrLine], pool: list[OcrLine], width: int) -> list[OcrLine]:
    selected = dedupe_lines(selected)
    pool = dedupe_lines(pool)
    if not selected:
        return []
    center = sum(line_center_x(line) for line in selected) / len(selected)
    median_height = sorted(line.height for line in selected)[len(selected) // 2]
    min_y = min(line.y for line in selected)
    max_y = max(line.y + line.height for line in selected)
    expanded = list(selected)
    for candidate in pool:
        if candidate in expanded:
            continue
        candidate_center = line_center_x(candidate)
        candidate_height = candidate.height
        if abs(candidate_center - center) > max(width * 0.18, median_height * 2.2):
            continue
        if abs(candidate_height - median_height) > max(12.0, median_height * 0.45):
            continue
        if candidate.y < min_y - max(28.0, median_height * 1.6) or candidate.y > max_y + max(34.0, median_height * 1.8):
            continue
        if candidate.y > max_y + max(6.0, median_height * 0.35) and candidate.y - max_y > max(26.0, median_height * 1.1):
            continue
        if candidate.y < min_y and min_y - candidate.y > max(26.0, median_height * 1.1):
            continue
        expanded.append(candidate)
    return sorted(expanded, key=lambda line: (line.y, line.x))


def overlay_block_candidates(lines: list[OcrLine], width: int, height: int) -> list[list[OcrLine]]:
    """返回所有“宽、居中、可能是覆盖层”的候选块（已按垂直邻近合并）。"""
    lines = dedupe_lines(lines)
    min_width = max(90.0, width * 0.16)
    min_height = max(16.0, height * 0.018)
    center_tolerance = width * 0.28
    candidates = [
        line for line in lines
        if content_length(line.text) >= 2
        and line.width >= min_width
        and line.height >= min_height
        and line.width / max(line.height, 1.0) >= 1.8
        and abs(line_center_x(line) - width / 2) <= center_tolerance
    ]
    if not candidates:
        return []

    candidates.sort(key=lambda line: (line.y, line.x))
    blocks: list[list[OcrLine]] = []
    current: list[OcrLine] = [candidates[0]]
    for line in candidates[1:]:
        prev = current[-1]
        vertical_gap = line.y - (prev.y + prev.height)
        height_ratio = line.height / max(prev.height, 1.0)
        center_distance = abs(line_center_x(line) - line_center_x(prev))
        if vertical_gap <= max(20.0, min(prev.height, line.height) * 0.95) and 0.55 <= height_ratio <= 1.8 and center_distance <= max(width * 0.14, 40):
            current.append(line)
        else:
            blocks.append(current)
            current = [line]
    blocks.append(current)

    blocks = [
        block for block in blocks
        if len(block) > 1 or (
            block[0].width >= min_width
            and block[0].height >= min_height
            and abs(line_center_x(block[0]) - width / 2) <= width * 0.12
        )
    ]

    merged_blocks: list[list[OcrLine]] = []
    for block in blocks:
        if not merged_blocks:
            merged_blocks.append(block)
            continue
        previous = merged_blocks[-1]
        prev_center = sum(line_center_x(line) for line in previous) / len(previous)
        block_center = sum(line_center_x(line) for line in block) / len(block)
        prev_height = sorted(line.height for line in previous)[len(previous) // 2]
        block_height = sorted(line.height for line in block)[len(block) // 2]
        prev_bottom = previous[-1].y + previous[-1].height
        block_top = block[0].y
        gap = block_top - prev_bottom
        if (
            gap <= max(40.0, min(prev_height, block_height) * 1.9)
            and abs(prev_center - block_center) <= max(width * 0.08, 28.0)
            and 0.65 <= block_height / max(prev_height, 1.0) <= 1.45
        ):
            merged_blocks[-1] = previous + block
        else:
            merged_blocks.append(block)
    return merged_blocks


def is_large_overlay_block(block: list[OcrLine], width: int, height: int) -> bool:
    """仅看尺寸/位置：块是否为“明显大字号、居中的覆盖层”。用于歧义检测，不要求置信/字符数。"""
    if not block or len(block) > MAX_OVERLAY_LINES:
        return False
    heights = sorted(line.height for line in block)
    median_height = heights[len(heights) // 2]
    centers = [line_center_x(line) for line in block]
    center_bias = abs((sum(centers) / len(centers)) - (width / 2))
    rel_height = median_height / height if height else 0.0
    return rel_height >= MIN_OVERLAY_REL_HEIGHT and center_bias <= width * 0.22


def dominant_pure_cluster(block: list[OcrLine], width: int) -> list[OcrLine]:
    """从候选块中提取“居中对齐最一致”的子集，排除另一段落在同一区域混入（如书页正文）。

    真实字幕覆盖层是单一居中的紧凑文本列；当画面里字幕与一大段书页正文落在同一垂直带、
    被合并成同一个块时，书页正文通常是对齐方式不同（左/右/换行）的离散行。这里以每个候选
    行为轴心、只接纳中心线偏差在窄带内的同行，挑出最大的一组作为“可靠字幕候选”，
    其余（另一段落）行不进入可靠 text，仅保留在 candidateText 供 Agent 复核。
    """
    if not block:
        return []
    # 容差取“行高的一小部分”而非帧宽比例：字幕行中心线彼此仅差几个像素，而另一段落在
    # 同一带内的离散行（即便横向偏差 ~20px）也会被排除，不会重新并入可靠字幕。
    heights = sorted(line.height for line in block)
    median_height = heights[len(heights) // 2]
    tol = max(12.0, median_height * 0.30)
    best: list[OcrLine] = []
    for axis in (line_center_x(line) for line in block):
        group = [line for line in block if abs(line_center_x(line) - axis) <= tol]
        if len(group) > len(best):
            best = group
    return best


def select_overlay_block(lines: list[OcrLine], width: int, height: int) -> list[OcrLine]:
    merged_blocks = overlay_block_candidates(lines, width, height)
    if not merged_blocks:
        return []
    scored: list[tuple[float, list[OcrLine]]] = []
    for block in merged_blocks:
        if len(block) < 1 or len(block) > 12:
            continue
        heights = sorted(line.height for line in block)
        widths = sorted(line.width for line in block)
        centers = [line_center_x(line) for line in block]
        med_height = heights[len(heights) // 2]
        med_width = widths[len(widths) // 2]
        center_spread = max(centers) - min(centers)
        center_bias = abs((sum(centers) / len(centers)) - (width / 2))
        vertical_span = block[-1].y + block[-1].height - block[0].y
        char_total = sum(content_length(line.text) for line in block)
        line_count = len(block)
        # 快速路径：明显大字号覆盖层优先；密集小字号多行书页正文必须大幅压低评分。
        # （真正的安全阀是 is_reliable_overlay_block 的相对字号/行数门槛，低评分块也会被判定不可靠。）
        score = (
            med_height * 8.0
            + med_width * 0.05
            + char_total * 1.5
            - line_count * 40
            - center_bias * 0.2
            - center_spread * 0.08
            - vertical_span * 0.02
        )
        scored.append((score, block))

    if not scored:
        return []
    best = max(scored, key=lambda item: item[0])[1]
    if not best:
        return []
    return best


def crop_subtitle_region(image: np.ndarray) -> tuple[np.ndarray, int, int]:
    height, width = image.shape[:2]
    left = max(0, int(width * 0.12))
    right = min(width, int(width * 0.88))
    top = max(0, int(height * 0.36))
    bottom = min(height, int(height * 0.74))
    return image[top:bottom, left:right], left, top


def offset_lines(lines: list[OcrLine], dx: int, dy: int) -> list[OcrLine]:
    return [
        OcrLine(
            text=line.text,
            confidence=line.confidence,
            x=round(line.x + dx, 2),
            y=round(line.y + dy, 2),
            width=line.width,
            height=line.height,
        )
        for line in lines
    ]


def is_reliable_overlay_block(block: list[OcrLine], width: int, height: int) -> bool:
    if len(block) < 1:
        return False
    if len(block) > MAX_OVERLAY_LINES:
        return False
    heights = sorted(line.height for line in block)
    widths = sorted(line.width for line in block)
    centers = [line_center_x(line) for line in block]
    median_height = heights[len(heights) // 2]
    median_width = widths[len(widths) // 2]
    center_bias = abs((sum(centers) / len(centers)) - (width / 2))
    vertical_span = block[-1].y + block[-1].height - block[0].y
    char_total = sum(content_length(line.text) for line in block)
    average_confidence = sum(line.confidence for line in block) / len(block)
    # 相对字号是区分“大字号覆盖字幕”与“小字号密集书页正文”的关键门槛。
    rel_height = median_height / height if height else 0.0
    return (
        char_total >= 8
        and average_confidence >= 75
        and median_width >= 90
        and center_bias <= width * 0.22
        and rel_height >= MIN_OVERLAY_REL_HEIGHT
        and vertical_span <= max(140.0, median_height * 12.0)
    )


def recognize_fast(engine: PaddleOCR, image: np.ndarray, width: int, height: int) -> dict[str, Any]:
    # 在线快速路径：只裁剪中央字幕区域并做一次 OCR。
    # 无论字幕块是否达到可靠条件，都绝不进入原图/灰度/二值/反色增强路径。
    subtitle_crop, left, top = crop_subtitle_region(image)
    subtitle_lines = dedupe_lines(offset_lines(run_ocr(engine, subtitle_crop), left, top))
    # 歧义检测：若同一画面存在两个及以上“明显大字号覆盖层”区域（如字幕叠加层 + 书页大标题），
    # 快速路径无法可靠区分哪个才是真实字幕，宁可判为不确定并交离线 Agent 复核，
    # 也绝不把书页正文标成可靠字幕自动成功。
    large_blocks = [b for b in overlay_block_candidates(subtitle_lines, width, height) if is_large_overlay_block(b, width, height)]
    ambiguous = len(large_blocks) >= 2
    overlay_block = select_overlay_block(subtitle_lines, width, height)
    # 从选中块中只取“居中对齐最一致”的子集作为可靠字幕候选：字幕是单一居中文本列，
    # 书页正文等另一段落通常对齐方式不同（左/右/换行），会被分离出去，不进入可靠 text。
    pure_block = dominant_pure_cluster(overlay_block, width) if overlay_block else []
    reliable = bool(pure_block) and is_reliable_overlay_block(pure_block, width, height) and not ambiguous
    if pure_block:
        # 不调用 expand_block_lines（其横向容差过宽，会把已分离的书页正文行又拉回）；
        # 仅用 refine_block_lines 在同一居中子集内挑选最佳识别行。
        selected = refine_block_lines(pure_block, subtitle_lines)
    else:
        # 没有可信任的居中字幕块：不重试原图/增强，直接返回空候选（在线不再多跑 OCR）。
        selected = []
    selected = dedupe_lines(selected)
    selected = [choose_line(cluster) for cluster in cluster_lines(selected)]
    selected = [line for line in selected if content_length(line.text) >= 4]
    selected.sort(key=lambda line: (line.y, line.x))
    merged_text = "\n".join(line.text for line in selected)
    confidence = round(sum(line.confidence for line in selected) / len(selected), 2) if selected else 0.0
    # 可靠结果仅在明确大字号、居中、对齐一致的覆盖层时产出；否则清空 text，仅保留最佳努力
    # 候选供 Agent 复核，并标记 reviewRequired=true（下游一律进人工确认，绝不把书页正文
    # 当成可靠字幕自动成功）。
    candidate_text = merged_text or None
    if not reliable:
        merged_text = ""
        confidence = 0.0
    return {
        "text": merged_text,
        "candidateText": candidate_text,
        "confidence": confidence,
        "lines": [line.__dict__ for line in selected],
        "variant": "fast",
        "reviewRequired": not reliable,
        "width": width,
        "height": height,
    }


def recognize_frame(engine: PaddleOCR, image: np.ndarray, mode: str = "fast") -> dict[str, Any]:
    # cache key 必须包含 OCR mode，避免 fast / enhanced 缓存串用。
    key = f"{image_hash(image)}|{mode}"
    cached = _CACHE.get(key)
    if cached is not None:
        return cached
    width = int(image.shape[1])
    height = int(image.shape[0])
    if mode == "enhanced":
        result = recognize_enhanced(engine, image)
    else:
        result = recognize_fast(engine, image, width, height)
    _CACHE[key] = result
    return result


def recognize_enhanced(engine: PaddleOCR, image: np.ndarray) -> dict[str, Any]:
    key = image_hash(image)
    cached = _CACHE.get(key)
    if cached is not None:
        return cached

    original_lines = run_ocr(engine, image)
    original_lines = dedupe_lines(original_lines)
    original_confidence, _, _ = score_lines(original_lines)
    original_chars = sum(content_length(line.text) for line in original_lines)
    width = int(image.shape[1])
    height = int(image.shape[0])
    overlay_block = select_overlay_block(original_lines, width, height)
    if overlay_block and is_reliable_overlay_block(overlay_block, width):
        selected = refine_block_lines(expand_block_lines(overlay_block, original_lines, width), original_lines)
        variant = "original"
    elif original_lines and len(original_lines) <= 12 and original_confidence >= 75 and original_chars >= 8:
        selected = original_lines
        variant = "original"
    else:
        subtitle_crop, left, top = crop_subtitle_region(image)
        subtitle_lines = offset_lines(run_ocr(engine, subtitle_crop), left, top)
        subtitle_lines = dedupe_lines(subtitle_lines)
        subtitle_overlay = select_overlay_block(subtitle_lines, width, height)
        if subtitle_overlay and is_reliable_overlay_block(subtitle_overlay, width):
            selected = refine_block_lines(expand_block_lines(subtitle_overlay, subtitle_lines, width), subtitle_lines)
            variant = "original"
        else:
            all_lines = list(original_lines)
            all_lines.extend(subtitle_lines)
            all_lines = dedupe_lines(all_lines)
            if not subtitle_overlay:
                subtitle_overlay = select_overlay_block(all_lines, width, height)
            if subtitle_overlay:
                selected = refine_block_lines(expand_block_lines(subtitle_overlay, all_lines, width), all_lines)
            else:
                clusters = cluster_lines(all_lines)
                selected = [choose_line(cluster) for cluster in clusters]
            variant = "enhanced"
        if variant == "enhanced":
            for _, candidate in preprocess_variants(image)[1:]:
                all_lines.extend(run_ocr(engine, candidate))
            all_lines = dedupe_lines(all_lines)
            if not subtitle_overlay:
                subtitle_overlay = select_overlay_block(all_lines, width, height)
            if subtitle_overlay:
                selected = refine_block_lines(expand_block_lines(subtitle_overlay, all_lines, width), all_lines)
            else:
                clusters = cluster_lines(all_lines)
                selected = [choose_line(cluster) for cluster in clusters]
    selected = dedupe_lines(selected)
    selected = [choose_line(cluster) for cluster in cluster_lines(selected)]
    selected = [line for line in selected if content_length(line.text) >= 4]
    selected.sort(key=lambda line: (line.y, line.x))
    text = "\n".join(line.text for line in selected)
    confidence = round(sum(line.confidence for line in selected) / len(selected), 2) if selected else 0.0
    result = {
        "text": text,
        "candidateText": text or None,
        "confidence": confidence,
        "lines": [line.__dict__ for line in selected],
        "variant": variant,
        "width": int(image.shape[1]),
        "height": int(image.shape[0]),
    }
    _CACHE[key] = result
    return result


def main() -> None:
    engine = make_engine()
    active_profile = os.environ.get("VIDEO_OCR_MODEL_PROFILE", "mobile_a")
    print(json.dumps({"ready": True, "backend": "paddleocr", "modelProfile": active_profile}, ensure_ascii=False), flush=True)
    for raw_line in sys.stdin:
        try:
            request = json.loads(raw_line)
            mode = request.get("mode", "fast")
            if mode not in ("fast", "enhanced"):
                mode = "fast"
            encoded = request.get("imageBase64", "")
            image_bytes = base64.b64decode(encoded, validate=True)
            image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise ValueError("video_ocr_image_decode_failed")
            response = {"id": request.get("id"), "result": recognize_frame(engine, image, mode)}
        except Exception as error:
            response = {"id": request.get("id") if "request" in locals() else None, "error": str(error)}
        print(json.dumps(response, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
