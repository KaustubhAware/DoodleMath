"""Run the five opt-in Gemini checks requested in the project brief.

Execute with: python tests/gemini_staged_smoke.py
The script generates its own tiny test image and prints statuses only.
"""
import json
from io import BytesIO
from pathlib import Path
import sys

from PIL import Image, ImageDraw
from google import genai
from google.genai import types

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from apps.calculator.services.gemini_service import analyze_image
from apps.calculator.utils import _gemini_response_json_schema
from constants import GEMINI_API_KEY, GEMINI_API_VERSION, GEMINI_MODEL, GEMINI_TIMEOUT_MS


def main() -> None:
    if not GEMINI_API_KEY or not GEMINI_MODEL:
        raise SystemExit("Set GEMINI_API_KEY and GEMINI_MODEL in backend/.env first")
    image = Image.new("RGB", (240, 140), "black")
    draw = ImageDraw.Draw(image)
    draw.ellipse((75, 25, 165, 115), outline="white", width=4)
    draw.text((12, 8), "2 + 2", fill="white")
    image_bytes = BytesIO()
    image.save(image_bytes, format="PNG")
    client = genai.Client(
        api_key=GEMINI_API_KEY,
        http_options=types.HttpOptions(api_version=GEMINI_API_VERSION, timeout=GEMINI_TIMEOUT_MS),
    )

    stages = [
        ("A text-only", lambda: client.models.generate_content(model=GEMINI_MODEL, contents="Reply with the single word OK.")),
        ("B image-only", lambda: client.models.generate_content(model=GEMINI_MODEL, contents=[types.Part.from_bytes(data=image_bytes.getvalue(), mime_type="image/png"), "Describe this image briefly."])),
        ("C structured JSON", lambda: client.models.generate_content(model=GEMINI_MODEL, contents="Return one math result for 2 + 2.", config=types.GenerateContentConfig(response_mime_type="application/json", response_json_schema=_gemini_response_json_schema(), temperature=0.1))),
        ("D image + structured JSON", lambda: client.models.generate_content(model=GEMINI_MODEL, contents=[types.Part.from_bytes(data=image_bytes.getvalue(), mime_type="image/png"), "Read the equation and return a math result."], config=types.GenerateContentConfig(response_mime_type="application/json", response_json_schema=_gemini_response_json_schema(), temperature=0.1))),
        ("E full MathCanvas service", lambda: analyze_image(image, {})),
    ]
    failures = 0
    for label, request in stages:
        try:
            response = request()
            if label.startswith("E "):
                json.dumps(response)
            elif not getattr(response, "text", None):
                raise RuntimeError("provider returned no text")
            print(f"{label}: PASS")
        except Exception as exc:  # diagnostics omit provider messages and credentials
            failures += 1
            print(f"{label}: FAIL ({type(exc).__name__})")
    raise SystemExit(1 if failures else 0)


if __name__ == "__main__":
    main()
