import base64
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image
from io import BytesIO

from main import app
from apps.calculator.utils import GeminiCalculationError


class ApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health(self) -> None:
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"message": "Server is running"})

    def test_invalid_image_is_rejected(self) -> None:
        response = self.client.post("/calculate", json={"image": "data:image/png;base64,not-image"})
        self.assertEqual(response.status_code, 400)

    def test_provider_failure_is_translated_to_safe_api_error(self) -> None:
        image = Image.new("RGB", (2, 2), "white")
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        payload = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()
        failure = GeminiCalculationError("Gemini is unavailable", 503, "service_unavailable")
        with patch("apps.calculator.route.analyze_image", side_effect=failure):
            response = self.client.post("/calculate", json={"image": payload, "dict_of_vars": {}})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"]["category"], "service_unavailable")


if __name__ == "__main__":
    unittest.main()
