import json
import logging
from io import BytesIO
from typing import Any

from PIL import Image

from apps.calculator.prompt_builder import build_prompt
from apps.calculator.utils import (
    GeminiCalculationError,
    _gemini_generate_config,
    _provider_diagnostic,
    validate_model_payload,
)
from constants import (
    GEMINI_API_KEY,
    GEMINI_API_VERSION,
    GEMINI_FALLBACK_MODEL,
    GEMINI_MODEL,
    GEMINI_TIMEOUT_MS,
)

logger = logging.getLogger(__name__)


def _generate(client: Any, model: str, image_bytes: bytes, prompt: str) -> str:
    from importlib.metadata import PackageNotFoundError, version

    from google.genai import types

    config = _gemini_generate_config()
    try:
        sdk_version = version("google-genai")
    except PackageNotFoundError:
        sdk_version = "unknown"
    logger.info(
        "Gemini request model=%s sdk=%s api_version=%s method=generateContent input_image_mime=image/png config=%s",
        model,
        sdk_version,
        getattr(client._api_client._http_options, "api_version", "sdk-default"),
        json.dumps({
            "response_mime_type": config.response_mime_type,
            "response_json_schema": "array[GeminiResult]",
            "temperature": config.temperature,
        }),
    )
    response = client.models.generate_content(
        model=model,
        contents=[types.Part.from_bytes(data=image_bytes, mime_type="image/png"), prompt],
        config=config,
    )
    text = getattr(response, "text", None)
    if not text:
        raise ValueError(f"{model} returned no text")
    return text


def _provider_failure(exc: Exception) -> GeminiCalculationError:
    diagnostic = _provider_diagnostic(exc)
    status = diagnostic["http_status"]
    provider_status = (diagnostic.get("google_status") or "").upper()
    provider_message = (diagnostic.get("message") or "").lower()
    if status == 429 or provider_status in {"RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED"}:
        category, http_status = "quota_exceeded", 429
        message = "Gemini quota or rate limit was exceeded. Check the project's API limits and try again later."
    elif status in (401, 403) or provider_status in {"UNAUTHENTICATED", "PERMISSION_DENIED"}:
        category, http_status = "invalid_api_key", 502
        message = "Gemini rejected the configured API key or the project lacks API permission. Check the key and project access."
    elif status == 404 or provider_status == "NOT_FOUND":
        category, http_status = "model_not_found", 502
        message = f"Gemini model '{GEMINI_MODEL}' was not found or is unavailable to this project."
    elif status == 400 or provider_status == "INVALID_ARGUMENT":
        category, http_status = "invalid_request", 502
        message = "Gemini rejected the request configuration."
    elif status is not None and status >= 500:
        category, http_status = "service_unavailable", 503
        message = "Gemini is temporarily unavailable. Please try again shortly."
    elif "api key not valid" in provider_message or "invalid api key" in provider_message:
        category, http_status = "invalid_api_key", 502
        message = "Gemini rejected the configured API key. Check the key and project access."
    else:
        category, http_status = "gemini_request_failed", 502
        message = "Gemini could not process this drawing."
    logger.warning(
        "Gemini request failed model=%s sdk_error=%s diagnostic=%s",
        GEMINI_MODEL,
        type(exc).__name__,
        json.dumps(diagnostic, ensure_ascii=True),
    )
    return GeminiCalculationError(message, http_status, category, diagnostic)


def analyze_image(img: Image.Image, dict_of_vars: dict[str, Any]) -> list[dict[str, Any]]:
    """Send a validated canvas image to Gemini and validate its structured results."""
    if not GEMINI_API_KEY:
        raise GeminiCalculationError("Gemini is not configured. Set GEMINI_API_KEY in backend/.env.", 503, "configuration")
    if not GEMINI_MODEL:
        raise GeminiCalculationError("Gemini is not configured. Set GEMINI_MODEL in backend/.env.", 503, "configuration")

    from google import genai
    from google.genai.errors import APIError
    from google.genai import types

    buffer = BytesIO()
    img.convert("RGB").save(buffer, format="PNG")
    prompt = build_prompt(dict_of_vars or {})
    client = genai.Client(
        api_key=GEMINI_API_KEY,
        http_options=types.HttpOptions(api_version=GEMINI_API_VERSION, timeout=GEMINI_TIMEOUT_MS),
    )
    try:
        return validate_model_payload(_generate(client, GEMINI_MODEL, buffer.getvalue(), prompt), dict_of_vars)
    except GeminiCalculationError:
        raise
    except APIError as exc:
        diagnostic = _provider_diagnostic(exc)
        is_missing = diagnostic.get("http_status") == 404 or diagnostic.get("google_status") == "NOT_FOUND"
        if GEMINI_FALLBACK_MODEL and GEMINI_FALLBACK_MODEL != GEMINI_MODEL and is_missing:
            logger.info("Primary Gemini model unavailable; trying configured fallback model=%s", GEMINI_FALLBACK_MODEL)
            try:
                return validate_model_payload(_generate(client, GEMINI_FALLBACK_MODEL, buffer.getvalue(), prompt), dict_of_vars)
            except APIError as fallback_exc:
                raise _provider_failure(fallback_exc) from None
        raise _provider_failure(exc) from None
    except (TimeoutError, ConnectionError, OSError):
        logger.warning("Gemini network failure model=%s", GEMINI_MODEL)
        raise GeminiCalculationError("Could not connect to Gemini. Check the network and try again.", 503, "network") from None
    except Exception as exc:
        if type(exc).__name__.lower() in {"connecterror", "timeoutexception", "networkerror", "connectionerror"}:
            logger.warning("Gemini network failure model=%s error_type=%s", GEMINI_MODEL, type(exc).__name__)
            raise GeminiCalculationError("Could not connect to Gemini. Check the network and try again.", 503, "network") from None
        logger.warning("Gemini response processing failed model=%s error_type=%s", GEMINI_MODEL, type(exc).__name__)
        raise GeminiCalculationError("Gemini returned an invalid response. Please try again.", 502, "invalid_response") from None
