import base64
import binascii
import logging
from io import BytesIO
import re

from fastapi import APIRouter
from fastapi import HTTPException
from PIL import Image, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from apps.calculator.services.gemini_service import analyze_image
from apps.calculator.utils import GeminiCalculationError
from schema import ImageData

logger = logging.getLogger(__name__)
router = APIRouter()
MAX_IMAGE_BYTES = 8 * 1024 * 1024
ALLOWED_FORMATS = {"PNG", "JPEG", "WEBP"}
DATA_URL_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,", re.IGNORECASE)


def decode_image(image_field: str) -> Image.Image:
    payload = image_field.strip()
    if not payload:
        raise ValueError("Image payload is empty")

    if payload.startswith("data:"):
        match = DATA_URL_RE.match(payload)
        if not match:
            raise ValueError("Image data URL must use PNG, JPEG, or WebP base64 data")
        payload = payload[match.end() :]

    payload = "".join(payload.split())
    if len(payload) > ((MAX_IMAGE_BYTES + 2) // 3) * 4:
        raise ValueError("Image exceeds the 8 MB limit")
    padding = (-len(payload)) % 4
    if padding:
        payload += "=" * padding

    try:
        image_bytes = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Image payload is not valid base64") from exc

    if not image_bytes:
        raise ValueError("Decoded image is empty")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image exceeds the 8 MB limit")

    try:
        image = Image.open(BytesIO(image_bytes))
        image_format = image.format
        if image_format not in ALLOWED_FORMATS:
            raise ValueError("Image format must be PNG, JPEG, or WebP")
        if image.width * image.height > 20_000_000:
            raise ValueError("Image dimensions exceed the 20 megapixel limit")
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("Decoded bytes are not a readable image") from exc

    # Normalize transparency and color modes to a Gemini-friendly PNG image.
    return image.convert("RGB")


@router.post("")
async def calculate(data: ImageData) -> dict:
    try:
        image = decode_image(data.image)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        result = await run_in_threadpool(analyze_image, image, data.dict_of_vars)
        return {"message": "Image processed", "data": result, "status": "success"}
    except GeminiCalculationError as exc:
        logger.warning("Calculation failed category=%s status=%s", exc.category, exc.status_code)
        detail = {"message": str(exc), "category": exc.category}
        if exc.diagnostic:
            detail["diagnostic"] = exc.diagnostic
        raise HTTPException(
            status_code=exc.status_code,
            detail=detail,
        ) from None
    except Exception as exc:
        logger.error("Unexpected calculation failure error_type=%s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Unexpected calculation failure") from None
