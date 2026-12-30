"""Local single-page Benz OCR service. No images/results are written to disk."""
import asyncio
import hmac
import io
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from datetime import date
from pathlib import Path
import re
from time import perf_counter
import uuid

ROOT = Path(__file__).resolve().parent
for key, subdir in {"PADDLE_PDX_CACHE_HOME": "paddlex", "HF_HOME": "huggingface",
                    "MODELSCOPE_CACHE": "modelscope", "MPLCONFIGDIR": "matplotlib"}.items():
    os.environ[key] = str(ROOT / ".cache" / subdir)
os.environ["PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK"] = "True"
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"
if os.name == "nt":
    os.environ["PADDLE_PDX_LOCAL_FONT_FILE_PATH"] = str(Path(os.environ["WINDIR"]) / "Fonts/malgun.ttf")

from aiohttp import web
import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

logger = logging.getLogger("NewcarOCR")


def crop_regions(image, regions):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    mask = cv2.threshold(gray, 100, 255, cv2.THRESH_BINARY_INV)[1]
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        raise ValueError("layout")
    x, y, width, height = cv2.boundingRect(max(contours, key=cv2.contourArea))
    if width * height < image.shape[0] * image.shape[1] * 0.35:
        raise ValueError("layout")
    crops, names = [], []
    for name, (left, top, right, bottom) in regions.items():
        if not (0 <= left < right <= 1 and 0 <= top < bottom <= 1):
            raise ValueError("configuration")
        crop = image[y + round(top * height):y + round(bottom * height),
                     x + round(left * width):x + round(right * width)].copy()
        ink = cv2.threshold(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), 200, 255, cv2.THRESH_BINARY_INV)[1]
        points = cv2.findNonZero(ink)
        if points is None:
            if name == "carName2":
                continue
            raise ValueError("empty-region")
        cx, cy, cw, ch = cv2.boundingRect(points)
        crops.append(cv2.copyMakeBorder(crop[cy:cy + ch, cx:cx + cw], 2, 2, 2, 2,
                                        cv2.BORDER_CONSTANT, value=(255, 255, 255)))
        names.append(name)
    return names, crops


def normalize(recognized):
    values = {name: text.strip() for name, (text, score) in recognized.items()}
    for name, (text, score) in recognized.items():
        if not text.strip() or score < 0.85:
            raise ValueError("low-confidence")
    if re.sub(r"\s", "", values["vinLabel"]) != "차대번호" or re.sub(r"\s", "", values["dateLabel"]) != "제작연월일":
        raise ValueError("layout")
    fields = {key: values[key] for key in ("carIdNo", "ownerName", "ownerAddress")}
    fields["carName"] = (values["carName1"] + " " + values.get("carName2", "")).strip()
    if not re.fullmatch(r"[A-HJ-NPR-Z0-9]{17}", fields["carIdNo"]):
        raise ValueError("vin")
    if not re.fullmatch(r"[0-9][0-9,\s]*원?", values["supplyAmount"]):
        raise ValueError("amount")
    fields["supplyAmount"] = re.sub(r"\D", "", values["supplyAmount"])
    if not re.fullmatch(r"[1-9][0-9]{0,11}", fields["supplyAmount"]):
        raise ValueError("amount")
    if not re.fullmatch(r"\d{6}-?\d{7}", re.sub(r"\s", "", values["ownerRegNo"])):
        raise ValueError("registration")
    fields["ownerRegNo"] = re.sub(r"\D", "", values["ownerRegNo"])
    if any(char in fields["ownerName"] for char in ",，\n"):
        raise ValueError("single-owner-only")
    for key in ("manufactureDate", "firstTransferDate"):
        match = re.fullmatch(r"(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일", values[key])
        if not match:
            raise ValueError("date")
        fields[key] = date(*map(int, match.groups())).strftime("%Y%m%d")
    return fields


class NewcarOcr:
    def __init__(self, model_dir):
        from paddleocr import TextRecognition
        self.regions = json.loads((ROOT / "newcar_ocr_benz.json").read_text(encoding="utf-8"))
        # ponytail: one upright Benz layout and single owner; other layouts need separate verified regions.
        self.model = TextRecognition(model_name="korean_PP-OCRv5_mobile_rec", model_dir=str(model_dir),
                                     device="cpu", cpu_threads=2, enable_mkldnn=False)

    def recognize(self, data):
        with Image.open(io.BytesIO(data)) as original:
            if original.format != "PNG" or max(original.size) > 4000 or original.width * original.height > 4_000_000:
                raise ValueError("image-size-or-format")
            image = cv2.cvtColor(np.array(original.convert("RGB")), cv2.COLOR_RGB2BGR)
        names, crops = crop_regions(image, self.regions)
        results = list(self.model.predict(crops))
        if len(results) != len(names):
            raise ValueError("missing-regions")
        recognized = {name: (result["rec_text"], float(result["rec_score"])) for name, result in zip(names, results)}
        return normalize(recognized)


def create_app(engine, token):
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
        raise ValueError("Set NEWCAR_OCR_TOKEN to 32..128 random ASCII letters/digits, underscore or hyphen")

    @web.middleware
    async def authenticate(request, handler):
        supplied = request.headers.get("X-OCR-Token", "")
        if not hmac.compare_digest(supplied.encode(), token.encode()):
            return web.json_response({"error": "unauthorized"}, status=401)
        return await handler(request)

    app = web.Application(client_max_size=5 * 1024 * 1024, middlewares=[authenticate])
    busy = False

    async def health(request):
        return web.json_response({"ready": True})

    async def recognize(request):
        nonlocal busy
        if request.content_type != "image/png":
            return web.json_response({"error": "png-required"}, status=415)
        payload = await request.read()
        if busy:
            return web.json_response({"error": "busy"}, status=503)
        busy = True
        request_id = uuid.uuid4().hex
        started = perf_counter()
        status = 500
        task = asyncio.create_task(asyncio.to_thread(engine.recognize, payload))
        try:
            result = await asyncio.shield(task)
            status = 200
            return web.json_response(result, headers={"Cache-Control": "no-store"})
        except (ValueError, UnidentifiedImageError, Image.DecompressionBombError):
            status = 422
            return web.json_response({"error": "unsupported-or-unreadable"}, status=status)
        except asyncio.CancelledError:
            # A disconnected client must not free the model while its worker is still running.
            await asyncio.gather(task, return_exceptions=True)
            raise
        except Exception:
            return web.json_response({"error": "recognition-failed"}, status=500)
        finally:
            busy = False
            logger.info("request=%s status=%s elapsedMs=%d", request_id, status, (perf_counter() - started) * 1000)

    async def close(application):
        if hasattr(engine, "model"):
            engine.model.close()

    app.router.add_get("/health", health)
    app.router.add_post("/recognize", recognize)
    app.on_cleanup.append(close)
    return app


if __name__ == "__main__":
    (ROOT / "logs").mkdir(exist_ok=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s",
                        handlers=[logging.StreamHandler(), RotatingFileHandler(ROOT / "logs/newcar_ocr.log",
                                  maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8")])
    token = os.environ.get("NEWCAR_OCR_TOKEN", "")
    model_dir = Path(os.environ.get("NEWCAR_OCR_MODEL_DIR", str(ROOT / "models/korean_PP-OCRv5_mobile_rec")))
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token) or not (model_dir / "inference.pdiparams").is_file():
        raise SystemExit("Check NEWCAR_OCR_TOKEN and NEWCAR_OCR_MODEL_DIR before starting.")
    engine = NewcarOcr(model_dir)
    web.run_app(create_app(engine, token), host="127.0.0.1", port=int(os.environ.get("NEWCAR_OCR_PORT", "18080")),
                access_log=None, print=lambda _: logger.info("ready: local OCR service"))
