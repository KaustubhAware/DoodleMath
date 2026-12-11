import json
import unittest

from google import genai
from google.genai import _common, models, types

from apps.calculator.utils import (
    GeminiCalculationError,
    GeminiResult,
    _gemini_generate_config,
    _gemini_response_json_schema,
    validate_model_payload,
)


class GeminiResponseSchemaTests(unittest.TestCase):
    def setUp(self) -> None:
        self.config = _gemini_generate_config()
        self.client = genai.Client(api_key="local-schema-test-only")
        parameters = types._GenerateContentParameters(
            model="schema-inspection-model",
            contents=["schema inspection"],
            config=self.config,
        )
        request = models._GenerateContentParameters_to_mldev(
            self.client._api_client,
            parameters,
            None,
            parameters,
        )
        request.pop("_url", None)
        self.wire_request = _common.convert_to_dict(request)
        self.wire_schema = self.wire_request["generationConfig"]["responseJsonSchema"]

    def test_no_snake_case_additional_properties_anywhere_on_wire(self) -> None:
        def assert_clean(value: object) -> None:
            if isinstance(value, dict):
                self.assertNotIn("additional_properties", value)
                for child in value.values():
                    assert_clean(child)
            elif isinstance(value, list):
                for child in value:
                    assert_clean(child)

        assert_clean(self.wire_schema)
        self.assertNotIn("responseSchema", self.wire_request["generationConfig"])

    def test_array_item_schema_and_required_fields(self) -> None:
        self.assertEqual(self.wire_schema["type"], "array")
        item_schema = self.wire_schema["items"]
        self.assertEqual(item_schema["type"], "object")
        self.assertEqual(
            item_schema["required"],
            ["type", "expr", "result", "assign"],
        )
        self.assertEqual(
            set(item_schema["properties"]),
            {"type", "expr", "result", "assign"},
        )

    def test_result_enum_descriptions_and_json_serialization(self) -> None:
        properties = self.wire_schema["items"]["properties"]
        self.assertEqual(
            properties["type"]["enum"],
            ["math", "assignment", "visual_description", "diagram"],
        )
        for name in ("type", "expr", "result", "assign"):
            self.assertTrue(properties[name].get("description"))
        json.dumps(self.wire_schema)

    def test_generated_items_remain_pydantic_validatable(self) -> None:
        item = GeminiResult.model_validate(
            {
                "type": "visual_description",
                "expr": "Ball",
                "result": "This appears to be a spherical ball.",
                "assign": False,
            }
        )
        self.assertEqual(item.type, "visual_description")

    def test_checkable_arithmetic_results_are_verified(self) -> None:
        result = validate_model_payload(
            '[{"type":"math","expr":"2 + 3 * 4","result":14,"assign":false}]'
        )
        self.assertEqual(result[0]["result"], 14)
        with self.assertRaises(GeminiCalculationError):
            validate_model_payload(
                '[{"type":"math","expr":"2 + 3 * 4","result":20,"assign":false}]'
            )

    def test_arithmetic_validation_uses_known_numeric_variables(self) -> None:
        result = validate_model_payload(
            '[{"type":"math","expr":"x + 2","result":10,"assign":false}]',
            {"x": 8},
        )
        self.assertEqual(result[0]["result"], 10)

    def test_unsupported_algebra_is_not_executed_or_rejected(self) -> None:
        result = validate_model_payload(
            '[{"type":"math","expr":"2x + 5","result":"21","assign":false}]'
        )
        self.assertEqual(result[0]["result"], "21")


if __name__ == "__main__":
    unittest.main()
