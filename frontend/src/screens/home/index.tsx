import { Calculator, Eraser, Loader2, Pencil, RotateCcw } from "lucide-react";
import { ColorSwatch } from "@mantine/core";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import Draggable from "react-draggable";
import { Link } from "react-router-dom";
import { Brand, BrandMark } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { SWATCHES } from "@/constants";
import { analyzeDrawing, readApiError } from "@/services/mathcanvas";

export interface ResponseItem {
  type: "math" | "assignment" | "visual_description" | "diagram";
  expr: string;
  result: string | number;
  assign: boolean;
}

export interface LatexPosition {
  x: number;
  y: number;
}

interface CanvasAnalysis {
  center: LatexPosition;
  hasInk: boolean;
}

interface ResultCard {
  id: number;
  type: ResponseItem["type"];
  expr: string;
  result: string | number;
  position: LatexPosition;
}

const MATHJAX_URL = "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml.js";
let mathJaxLoadPromise: Promise<void> | null = null;
let mathJaxTypesetQueue: Promise<void> = Promise.resolve();

function ensureMathJax(): Promise<void> {
  if (window.MathJax?.typesetPromise) return Promise.resolve();
  if (mathJaxLoadPromise) return mathJaxLoadPromise;

  window.MathJax = {
    tex: { inlineMath: [["$", "$"], ["\\(", "\\)"]], displayMath: [["$$", "$$"], ["\\[", "\\]"]] },
    startup: { typeset: false },
  };

  mathJaxLoadPromise = new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>("script[data-mathcanvas-mathjax]");
    const finish = () => {
      if (window.MathJax?.typesetPromise) resolve();
      else reject(new Error("MathJax loaded without its typesetting API"));
    };
    const fail = () => {
      mathJaxLoadPromise = null;
      script?.remove();
      reject(new Error("Could not load MathJax. Check your internet connection."));
    };

    if (!script) {
      script = document.createElement("script");
      script.src = MATHJAX_URL;
      script.async = true;
      script.dataset.mathcanvasMathjax = "true";
      script.addEventListener("load", finish, { once: true });
      script.addEventListener("error", fail, { once: true });
      document.head.appendChild(script);
    } else {
      script.addEventListener("load", finish, { once: true });
      script.addEventListener("error", fail, { once: true });
    }
  });
  return mathJaxLoadPromise;
}

function getPointerPosition(event: ReactPointerEvent<HTMLCanvasElement>): LatexPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function analyzeCanvas(canvas: HTMLCanvasElement): CanvasAnalysis {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || canvas.width === 0 || canvas.height === 0) {
    return { center: { x: 100, y: 120 }, hasInk: false };
  }

  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  // The canvas is opaque black, so detect ink by RGB distance from that background.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const red = data[offset];
      const green = data[offset + 1];
      const blue = data[offset + 2];
      if (red > 18 || green > 18 || blue > 18) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }

  if (maxX < 0 || maxY < 0) return { center: { x: 100, y: 120 }, hasInk: false };
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width / canvas.width;
  const scaleY = rect.height / canvas.height;
  return {
    center: { x: rect.left + ((minX + maxX) / 2) * scaleX, y: rect.top + ((minY + maxY) / 2) * scaleY },
    hasInk: true,
  };
}

export function getCanvasCenter(canvas: HTMLCanvasElement): LatexPosition {
  return analyzeCanvas(canvas).center;
}

function inferLegacyResultType(item: { expr: string; result: string | number; assign: boolean }): ResponseItem["type"] {
  if (item.assign) return "assignment";
  if (typeof item.result === "number" || /^\s*[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*$/.test(String(item.result))) {
    return "math";
  }
  if (/[=+*/^√∫×÷]|\s-\s|\d-\d|\\(?:frac|sqrt|sum|int)/.test(item.expr)) return "math";
  if (/^[A-Za-z][A-Za-z0-9_]*$/.test(item.expr) && /\d|[=+*/^√∫×÷]|\s-\s/.test(String(item.result))) {
    return "math";
  }
  return "visual_description";
}

function responseItems(value: unknown): ResponseItem[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("The server did not return any results");
  }
  return value.map((item): ResponseItem => {
    if (
      typeof item !== "object" || item === null ||
      typeof (item as ResponseItem).expr !== "string" ||
      !["string", "number"].includes(typeof (item as ResponseItem).result) ||
      (typeof (item as ResponseItem).result === "number" && !Number.isFinite((item as ResponseItem).result)) ||
      typeof (item as ResponseItem).assign !== "boolean"
    ) {
      throw new Error("The server returned a result in an invalid format");
    }
    const candidate = item as ResponseItem & { type?: unknown };
    const type = typeof candidate.type === "string" ? candidate.type : inferLegacyResultType(candidate);
    if (!["math", "assignment", "visual_description", "diagram"].includes(type)) {
      throw new Error("The server returned an unknown result type");
    }
    if (type !== "assignment" && candidate.assign) {
      throw new Error("Only assignment results may update variables");
    }
    if (type === "assignment" && !candidate.assign) {
      throw new Error("Assignment results must be marked as assignments");
    }
    if ((type === "visual_description" || type === "diagram") && typeof candidate.result !== "string") {
      throw new Error("Visual and diagram results must contain explanatory text");
    }
    return { ...candidate, type: type as ResponseItem["type"] };
  });
}

const LatexCard = memo(function LatexCard({ latex }: { latex: string }) {
  const nodeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const node = nodeRef.current;
    if (!node) return;
    node.textContent = latex;

    void ensureMathJax()
      .then(() => {
        if (cancelled || !node.isConnected || !window.MathJax?.typesetPromise) return;
        mathJaxTypesetQueue = mathJaxTypesetQueue
          .catch(() => undefined)
          .then(() => window.MathJax?.typesetPromise?.([node]).then(() => undefined));
        return mathJaxTypesetQueue;
      })
      .catch((error: unknown) => {
        if (!cancelled) node.textContent = error instanceof Error ? error.message : "Could not typeset result";
      });

    return () => {
      cancelled = true;
      if (window.MathJax?.typesetClear && node.isConnected) window.MathJax.typesetClear([node]);
    };
  }, [latex]);

  return <div ref={nodeRef} className="mathcanvas-latex" />;
});

const FloatingResult = memo(function FloatingResult({
  result,
  onMove,
  mobile,
}: {
  result: ResultCard;
  onMove: (id: number, position: LatexPosition) => void;
  mobile: boolean;
}) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const mathResult = result.type === "math" || result.type === "assignment";
  return (
    <Draggable
      nodeRef={nodeRef}
      position={result.position}
      disabled={mobile}
      bounds="parent"
      onDrag={(_event, data) => onMove(result.id, { x: data.x, y: data.y })}
      onStop={(_event, data) => onMove(result.id, { x: data.x, y: data.y })}
    >
      <div
        ref={nodeRef}
        className={`result-card absolute z-20 box-border w-fit max-w-[min(92vw,500px)] rounded-xl border border-white/20 bg-black/90 px-4 py-3 text-white shadow-2xl ${mobile ? "is-mobile-result" : "is-draggable-result"}`}
        aria-label={mobile ? "Analysis result" : "Draggable analysis result"}
      >
        {mathResult ? (
          <div className="math-result-content">
            <div className="result-eyebrow">{result.type === "assignment" ? "VARIABLE" : "MATH RESULT"}</div>
            {result.type === "assignment" ? (
              <div className="assignment-value"><span>{result.expr}</span><b><LatexCard latex={`\\(${String(result.result)}\\)`} /></b></div>
            ) : (
              <>
                <div className="result-expression"><LatexCard latex={`\\(${result.expr}\\)`} /></div>
                <div className="result-answer"><span>Answer</span><b><LatexCard latex={`\\(${String(result.result)}\\)`} /></b></div>
              </>
            )}
          </div>
        ) : (
          <div className="description-result">
            <div className="result-eyebrow">{result.type === "diagram" ? "DIAGRAM ANALYSIS" : "VISUAL UNDERSTANDING"}</div>
            <h2 className="result-title">{result.expr}</h2>
            <p className="mathcanvas-description">{String(result.result)}</p>
          </div>
        )}
      </div>
    </Draggable>
  );
});

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const varsRef = useRef<Record<string, string | number>>({});
  const inFlightRef = useRef(false);
  const cardIdRef = useRef(0);
  const colorRef = useRef("#ffffff");
  const brushSizeRef = useRef(3);
  const erasingRef = useRef(false);
  const [color, setColor] = useState("#ffffff");
  const [brushSize, setBrushSize] = useState(3);
  const [erasing, setErasing] = useState(false);
  const [dictOfVars, setDictOfVars] = useState<Record<string, string | number>>({});
  const [results, setResults] = useState<ResultCard[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [hasInk, setHasInk] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const cssWidth = Math.max(1, rect.width);
      const cssHeight = Math.max(1, rect.height);
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const nextWidth = Math.round(cssWidth * dpr);
      const nextHeight = Math.round(cssHeight * dpr);
      if (canvas.width === nextWidth && canvas.height === nextHeight) return;

      const snapshot = document.createElement("canvas");
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      if (snapshot.width > 0 && snapshot.height > 0) {
        snapshot.getContext("2d")?.drawImage(canvas, 0, 0);
      }

      canvas.width = nextWidth;
      canvas.height = nextHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.fillStyle = "#000000";
      context.fillRect(0, 0, cssWidth, cssHeight);
      if (snapshot.width > 0 && snapshot.height > 0) {
        context.drawImage(snapshot, 0, 0, snapshot.width, snapshot.height, 0, 0, cssWidth, cssHeight);
      }
      context.lineCap = "round";
      context.lineJoin = "round";
      context.lineWidth = 3;
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = "#000000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.restore();
    context.beginPath();
    drawingRef.current = false;
  }, []);

  const reset = useCallback(() => {
    clearCanvas();
    varsRef.current = {};
    setDictOfVars({});
    setResults([]);
    setErrorMessage("");
    setHasInk(false);
  }, [clearCanvas]);

  const startDrawing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (inFlightRef.current || !event.isPrimary || event.button !== 0) return;
    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    if (!context) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const { x, y } = getPointerPosition(event);
    context.strokeStyle = erasingRef.current ? "#090b0a" : colorRef.current;
    context.fillStyle = context.strokeStyle;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = brushSizeRef.current * (erasingRef.current ? 4 : 1);
    context.beginPath();
    context.arc(x, y, context.lineWidth / 2, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(x, y);
    drawingRef.current = true;
    setHasInk(true);
  };

  const draw = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    event.preventDefault();
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    context.strokeStyle = erasingRef.current ? "#090b0a" : colorRef.current;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = brushSizeRef.current * (erasingRef.current ? 4 : 1);
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent];
    for (const sample of samples) {
      const rect = event.currentTarget.getBoundingClientRect();
      context.lineTo(sample.clientX - rect.left, sample.clientY - rect.top);
      context.stroke();
      context.beginPath();
      context.moveTo(sample.clientX - rect.left, sample.clientY - rect.top);
    }
  };

  const stopDrawing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    event.currentTarget.getContext("2d")?.beginPath();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const runRoute = async () => {
    const canvas = canvasRef.current;
    if (!canvas || inFlightRef.current) return;
    const analysis = analyzeCanvas(canvas);
    if (!analysis.hasInk) {
      setErrorMessage("The canvas is empty. Draw something before running the analysis.");
      return;
    }
    inFlightRef.current = true;
    setIsLoading(true);
    setErrorMessage("");
    const image = canvas.toDataURL("image/png");
    const center = analysis.center;

    try {
      const items = responseItems(await analyzeDrawing(image, varsRef.current));

      const nextVars = { ...varsRef.current };
      const newResults = items.map((item, index): ResultCard => {
        if (item.type === "assignment" && item.assign) nextVars[item.expr.trim()] = item.result;
        return {
          id: cardIdRef.current++,
          type: item.type,
          expr: item.expr,
          result: item.result,
          position: { x: center.x + index * 14, y: center.y + index * 58 },
        };
      });

      varsRef.current = nextVars;
      setDictOfVars(nextVars);
      setResults((previous) => [...previous, ...newResults]);
      clearCanvas();
      setHasInk(false);
    } catch (error) {
      setErrorMessage(readApiError(error));
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const handleResultMove = useCallback((id: number, position: LatexPosition) => {
    setResults((previous) => previous.map((result) => result.id === id ? { ...result, position } : result));
  }, []);

  return (
    <div className="workspace relative w-full bg-black text-white">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 z-0 block h-full w-full touch-none"
        onPointerDown={startDrawing}
        onPointerMove={draw}
        onPointerUp={stopDrawing}
        onPointerCancel={stopDrawing}
        aria-label="DoodleMath drawing area"
      />

      <div className="workspace-toolbar pointer-events-auto fixed inset-x-0 top-0 z-30 flex flex-wrap items-center gap-3 border-b border-white/10 bg-black/90 px-4 py-3">
        <div className="toolbar-left">
          <Link to="/" className="workspace-brand" aria-label="Back to DoodleMath home"><Brand /></Link>
          <span className="workspace-title" title="Untitled canvas">Untitled canvas</span>
        </div>
        <div className="toolbar-center">
          <div className="tool-controls" role="group" aria-label="Drawing tools">
            <button type="button" className={`tool-toggle ${!erasing ? "active" : ""}`} aria-label="Pen tool" aria-pressed={!erasing} onClick={() => { erasingRef.current = false; setErasing(false); }}><Pencil size={15} /></button>
            <button type="button" className={`tool-toggle ${erasing ? "active" : ""}`} aria-label="Eraser tool" aria-pressed={erasing} onClick={() => { erasingRef.current = true; setErasing(true); }}><Eraser size={15} /></button>
            <label className="brush-size"><span>Size</span><input aria-label="Brush size" type="range" min="1" max="12" value={brushSize} onChange={(event) => { const next = Number(event.target.value); brushSizeRef.current = next; setBrushSize(next); }} /><span className="brush-size-value">{brushSize}</span></label>
          </div>
          <div className="workspace-colors" role="group" aria-label="Stroke colors">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => { colorRef.current = swatch; setColor(swatch); erasingRef.current = false; setErasing(false); }}
                title={`Stroke color ${swatch}`}
                aria-label={`Stroke color ${swatch}`}
                aria-pressed={!erasing && color === swatch}
                className="color-select"
              >
                <ColorSwatch color={swatch} size={19} style={{ outline: !erasing && color === swatch ? "2px solid #b8cc85" : "none", outlineOffset: 2 }} />
              </button>
            ))}
          </div>
        </div>
        <div className="toolbar-right">
          <Button variant="outline" onClick={reset}><RotateCcw size={16} />Clear</Button>
          <Button onClick={() => void runRoute()} disabled={isLoading} className="run-button">
            {isLoading ? <Loader2 className="animate-spin" size={16} /> : <Calculator size={16} />}
            {isLoading ? "Working" : "Run"}
          </Button>
        </div>
      </div>

      {!hasInk && results.length === 0 && !isLoading ? <div className="canvas-empty" aria-hidden="true"><BrandMark className="empty-mark-svg" /><strong>Start with a sketch, equation, or diagram.</strong><small>Draw freely. DoodleMath will help you make sense of it.</small></div> : null}

      {isLoading ? <div className="processing-pill" role="status"><Loader2 size={15} className="animate-spin" /> Understanding your drawing…</div> : null}

      {errorMessage ? (
        <div role="alert" className="workspace-error fixed left-4 top-20 z-30 max-w-lg rounded-lg border border-red-400/40 bg-red-950/95 px-3 py-2 text-sm text-red-100">
          {errorMessage}
        </div>
      ) : null}

      {Object.keys(dictOfVars).length > 0 ? (
        <div className="workspace-variables pointer-events-none fixed bottom-4 left-4 z-30 rounded-lg border border-white/15 bg-black/85 px-3 py-2 text-sm">
          <div className="mb-1 text-xs uppercase tracking-wide text-white/60">Variables</div>
          {Object.entries(dictOfVars).map(([name, value]) => <div key={name}>{name} = {String(value)}</div>)}
        </div>
      ) : null}

      <div className="results-layer" aria-live="polite">
        {results.map((result) => <FloatingResult key={result.id} result={result} onMove={handleResultMove} mobile={isMobile} />)}
      </div>
    </div>
  );
}
