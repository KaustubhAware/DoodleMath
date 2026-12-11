# MathCanvas

MathCanvas is an interactive drawing calculator. Draw arithmetic, algebra, variable assignments, calculus, diagrams, or sketches on a black canvas. Calculate sends the drawing to a FastAPI backend, which asks Google Gemini to read it and return structured results. Answers are typeset with MathJax and can be dragged around the page. Assigned variables such as `x = 8` are remembered and sent with the next drawing.

## Layout

```text
mathcanvas/
├── frontend/    React + TypeScript + Vite
└── backend/     Python + FastAPI + Gemini
```

The frontend runs at <http://localhost:5173>. The API runs at <http://localhost:8900>.

## 1. Backend

From `mathcanvas/backend` in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Open `.env` and set your key:

```text
GEMINI_API_KEY=your_real_key
GEMINI_MODEL=gemini-3.5-flash-lite
SERVER_URL=0.0.0.0
PORT=8900
```

Start the API:

```powershell
python main.py
```

The process serves `GET /` and `POST /calculate` with auto-reload. A healthy server responds to `GET http://localhost:8900/` with:

```json
{"message":"Server is running"}
```

bash / macOS / Linux equivalents:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
# edit .env and set GEMINI_API_KEY
python main.py
```

`POST /calculate` accepts JSON:

```json
{
  "image": "data:image/png;base64,...",
  "dict_of_vars": { "x": 8, "y": 10 }
}
```

A successful body looks like:

```json
{
  "message": "Image processed",
  "data": [{ "type": "math", "expr": "2x + y", "result": 26, "assign": false }],
  "status": "success"
}
```

The sample backend configuration selects `gemini-3.5-flash-lite`; `GEMINI_MODEL` is read from `backend/.env` with no model ID embedded as a source default. The API reports invalid image payloads as HTTP 400 and Gemini service failures with an appropriate non-success status (including invalid key, unavailable model, quota, and network errors). It never converts a failed Gemini request into a successful calculation.

Successful results use a `type` of `math`, `assignment`, `visual_description`, or `diagram`. Math and assignment results render with MathJax. Object descriptions and diagram explanations render as readable text cards. Older responses without `type` are still accepted as math or assignment results based on their `assign` flag.

## 2. Frontend

From `mathcanvas/frontend` in a second terminal:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

`.env` should contain:

```text
VITE_API_URL=http://localhost:8900
```

Restart `npm run dev` after changing `VITE_API_URL`. Vite only reads it at startup.

bash:

```bash
npm install
cp .env.example .env
npm run dev
```

Open <http://localhost:5173> for the product landing page, then choose **Open canvas** to enter the workspace at `/workspace`. Draw with a mouse, touch screen, or stylus; choose a pen color and size or switch to the eraser, then press **Calculate**. **Clear** removes strokes, rendered answers, and saved variables. Successful analysis clears the submitted strokes; failed requests leave them in place.

## Gemini verification

The backend sends a recursively sanitized `response_json_schema` with the explicit API version from `GEMINI_API_VERSION` (default `v1`). Pydantic validates the returned JSON after generation. The optional `GEMINI_FALLBACK_MODEL` is used only when the configured primary model returns a not-found error.

With credentials configured, run the five synthetic live checks from `backend`:

```powershell
python tests/gemini_staged_smoke.py
```

The script reports pass/fail only and covers text, image, structured JSON, image plus schema, and the full MathCanvas analysis service.

## Manual test checklist

Do these with a real `GEMINI_API_KEY` in `backend/.env` and both servers running.

1. **Arithmetic.** Draw `3 + 7` and press Calculate. Expect a draggable MathJax block showing `3 + 7 = 10` near the ink. The strokes clear after the answer appears.
2. **Assignment and reuse.** Reset. Draw `x = 8`, calculate, and confirm the Variables panel shows `x = 8`. Reset is not required between these steps if you want to keep variables; the canvas clears ink on its own. Draw `y = 10` and calculate. Draw `2x + y` and calculate. Expect `2x + y = 26`. The panel should list both variables.
3. **Calculus.** Reset. Draw `d/dx x^2` (or `d/dx` of `x^2`). Expect a derivative result of `2x`.
4. **Drag and reset.** Drag a rendered answer to another part of the screen. Press Reset. The answer, the ink, and the Variables panel all disappear, and a new drawing starts from an empty canvas.

Extra checks worth a pass:

- Draw an equation such as `2x + 3 = 11`. Expect `x = 4` and `x` stored in Variables.
- Switch swatches and confirm new strokes use the selected color.
- Draw on a phone or with touch: strokes should follow the finger and the page should not scroll.
- Stop the backend and press Calculate. The page should show an error and keep the drawing.

## Production build

```powershell
cd frontend
npm run build
npm run preview
```

The API command stays `python main.py` inside `backend` with the virtual environment activated.
