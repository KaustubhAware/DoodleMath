import json
import ast
import math
import operator
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

_VAR_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*$")
_API_KEY_RE = re.compile(r"AIza[0-9A-Za-z_-]{20,}")
_CREDENTIAL_RE = re.compile(r"(?i)(authorization|api[_ -]?key|access[_ -]?token)(\s*[:=]\s*)(?:bearer\s+)?[^\s,;]+")
_ARITHMETIC_OPERATORS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Pow: operator.pow,
    ast.Mod: operator.mod,
}


def _safe_numeric_expression(expression: str, variables: dict[str, Any]) -> float | None:
    """Evaluate a small arithmetic AST without eval; return None if unsupported."""
    cleaned = expression.strip().replace("\\,", "").replace("\\cdot", "*").replace("×", "*").replace("÷", "/")
    if any(token in cleaned for token in ("=", "\\", "{", "}")):
        return None
    try:
        tree = ast.parse(cleaned, mode="eval")
    except SyntaxError:
        return None

    def visit(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return visit(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return float(node.value)
        if isinstance(node, ast.Name):
            value = variables.get(node.id)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                return float(value)
            raise ValueError("unknown variable")
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            value = visit(node.operand)
            return value if isinstance(node.op, ast.UAdd) else -value
        if isinstance(node, ast.BinOp) and type(node.op) in _ARITHMETIC_OPERATORS:
            left, right = visit(node.left), visit(node.right)
            if isinstance(node.op, ast.Pow) and (abs(right) > 100 or abs(left) > 1e100):
                raise ValueError("exponent out of bounds")
            value = _ARITHMETIC_OPERATORS[type(node.op)](left, right)
            if not math.isfinite(value) or abs(value) > 1e100:
                raise ValueError("result out of bounds")
            return value
        raise ValueError("unsupported expression")

    try:
        return visit(tree)
    except (ArithmeticError, ValueError, OverflowError):
        return None


class GeminiCalculationError(Exception):
    """A safe, user-facing Gemini failure and optional redacted diagnostic."""

    def __init__(
        self,
        message: str,
        status_code: int,
        category: str,
        diagnostic: dict[str, Any] | None = None,
    ):
        super().__init__(message)
        self.status_code = status_code
        self.category = category
        self.diagnostic = diagnostic


class GeminiResult(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    type: Literal["math", "assignment", "visual_description", "diagram"]
    expr: str = Field(min_length=1, max_length=500)
    result: str | int | float
    assign: bool


def _strip_unsupported_schema_fields(value: Any) -> Any:
    """Remove Pydantic/JSON Schema keywords not accepted by Gemini's schema API."""
    if isinstance(value, dict):
        return {
            key: _strip_unsupported_schema_fields(child)
            for key, child in value.items()
            if key not in {"additional_properties", "additionalProperties"}
        }
    if isinstance(value, list):
        return [_strip_unsupported_schema_fields(child) for child in value]
    return value


def _gemini_response_json_schema() -> dict[str, Any]:
    """Return sanitized JSON Schema sent through response_json_schema."""
    schema = {
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "type": {
                    "type": "string",
                    "enum": ["math", "assignment", "visual_description", "diagram"],
                    "description": "The kind of result to render.",
                },
                "expr": {
                    "type": "string",
                    "description": "A math expression, variable name, object title, or diagram title.",
                },
                "result": {
                    "anyOf": [
                        {"type": "string"},
                        {"type": "integer"},
                        {"type": "number"},
                    ],
                    "description": "A numeric math result or plain-language explanation.",
                },
                "assign": {
                    "type": "boolean",
                    "description": "True only when expr is a variable assignment or solved variable.",
                },
            },
            "required": ["type", "expr", "result", "assign"],
        },
    }
    return _strip_unsupported_schema_fields(schema)


def _gemini_generate_config() -> Any:
    from google.genai import types

    return types.GenerateContentConfig(
        response_mime_type="application/json",
        response_json_schema=_gemini_response_json_schema(),
        temperature=0.1,
    )


def _legacy_result_type(raw: dict[str, Any]) -> str:
    if raw.get("assign") is True:
        return "assignment"
    expr = str(raw.get("expr", "")).strip()
    result = raw.get("result")
    if isinstance(result, (int, float)) and not isinstance(result, bool):
        return "math"
    if isinstance(result, str) and re.fullmatch(r"\s*[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*", result):
        return "math"
    math_markers = r"(?:[=+*/^√∫×÷]|\s-\s|\d-\d|\\(?:frac|sqrt|sum|int))"
    if re.search(math_markers, expr):
        return "math"
    if re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", expr) and isinstance(result, str):
        if re.search(r"\d|[=+*/^√∫×÷]|\s-\s", result):
            return "math"
    return "visual_description"


def _safe_text(value: Any, limit: int = 500) -> str:
    text = str(value or "")
    text = _API_KEY_RE.sub("[redacted]", text)
    text = _CREDENTIAL_RE.sub(r"\1\2[redacted]", text)
    text = re.sub(r"(?i)([?&]key=)[^&\s]+", r"\1[redacted]", text)
    return text[:limit]


def _provider_diagnostic(exc: Exception) -> dict[str, Any]:
    """Extract a bounded, credential-redacted subset of Google's API error."""
    raw = getattr(exc, "details", None)
    provider_error = raw.get("error", raw) if isinstance(raw, dict) else {}
    if not isinstance(provider_error, dict):
        provider_error = {}

    http_status = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    google_code = provider_error.get("code", getattr(exc, "code", None))
    google_status = provider_error.get("status", getattr(exc, "status", None))
    message = _safe_text(provider_error.get("message", getattr(exc, "message", "Google API request failed")))
    safe_details: list[dict[str, Any]] = []

    for detail in provider_error.get("details", [])[:8] if isinstance(provider_error.get("details"), list) else []:
        if not isinstance(detail, dict):
            continue
        safe_detail: dict[str, Any] = {}
        if detail.get("@type"):
            safe_detail["type"] = _safe_text(detail["@type"], 180)
        for field in ("reason", "domain"):
            if detail.get(field):
                safe_detail[field] = _safe_text(detail[field], 180)
        violations = detail.get("fieldViolations")
        if isinstance(violations, list):
            safe_detail["field_violations"] = [
                {
                    key: _safe_text(violation[key], 300)
                    for key in ("field", "description")
                    if key in violation
                }
                for violation in violations[:8]
                if isinstance(violation, dict)
            ]
        safe_details.append(safe_detail)

    parts = [f"Google HTTP {http_status or 'unknown'}"]
    if google_status:
        parts.append(_safe_text(google_status, 120))
    if google_code and str(google_code) != str(http_status):
        parts.append(f"code {_safe_text(google_code, 80)}")
    if message:
        parts.append(message)
    for detail in safe_details:
        for violation in detail.get("field_violations", []):
            field = violation.get("field", "request")
            description = violation.get("description", "Invalid field")
            parts.append(f"{field}: {description}")

    return {
        "http_status": http_status,
        "google_code": google_code,
        "google_status": _safe_text(google_status, 120) if google_status else None,
        "message": message,
        "details": safe_details,
        "summary": _safe_text("; ".join(parts), 1200),
    }


def validate_model_payload(text: str, dict_of_vars: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Parse and validate model output; accept the previous response shape too."""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        payload = json.loads(cleaned)
    except (TypeError, json.JSONDecodeError) as exc:
        raise GeminiCalculationError("Gemini returned invalid JSON. Please try again.", 502, "invalid_json") from exc

    if isinstance(payload, dict):
        payload = [payload]
    if not isinstance(payload, list) or not payload:
        raise GeminiCalculationError("Gemini returned no results. Please try again.", 502, "invalid_response")

    try:
        items = []
        for raw in payload:
            if not isinstance(raw, dict):
                raise TypeError("Each result must be an object")
            compatible = dict(raw)
            compatible.setdefault("type", _legacy_result_type(compatible))
            items.append(GeminiResult.model_validate(compatible))
    except (ValidationError, TypeError) as exc:
        raise GeminiCalculationError("Gemini returned results in an invalid format. Please try again.", 502, "invalid_response") from exc

    normalized: list[dict[str, Any]] = []
    for item in items:
        value = item.model_dump()
        if isinstance(value["result"], float) and value["result"].is_integer():
            value["result"] = int(value["result"])
        if value["type"] == "assignment" and not value["assign"]:
            raise GeminiCalculationError("Gemini returned an inconsistent assignment.", 502, "invalid_response")
        if value["type"] != "assignment" and value["assign"]:
            raise GeminiCalculationError("Only assignment results may update variables.", 502, "invalid_response")
        if value["type"] in {"visual_description", "diagram"} and not isinstance(value["result"], str):
            raise GeminiCalculationError("Visual and diagram results must contain explanatory text.", 502, "invalid_response")
        if value["assign"] and not _VAR_NAME_RE.fullmatch(value["expr"].strip()):
            raise GeminiCalculationError("Gemini returned an invalid variable assignment.", 502, "invalid_response")
        if value["type"] == "math" and isinstance(value["result"], (int, float)):
            expected = _safe_numeric_expression(value["expr"], dict_of_vars or {})
            if expected is not None and not math.isclose(expected, float(value["result"]), rel_tol=1e-9, abs_tol=1e-9):
                raise GeminiCalculationError("Gemini returned an inconsistent arithmetic result.", 502, "invalid_response")
        normalized.append(value)
    return normalized
