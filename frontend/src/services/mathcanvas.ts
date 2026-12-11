import axios from "axios";

export interface AnalysisResult {
  type: "math" | "assignment" | "visual_description" | "diagram";
  expr: string;
  result: string | number;
  assign: boolean;
}

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8900").replace(/\/$/, "");

export async function analyzeDrawing(
  image: string,
  dictOfVars: Record<string, string | number>,
): Promise<AnalysisResult[]> {
  const response = await axios.post(`${API_URL}/calculate`, {
    image,
    dict_of_vars: dictOfVars,
  }, { timeout: 90_000 });
  if (response.data?.status !== "success") {
    throw new Error("The analysis service returned an unsuccessful response");
  }
  if (!Array.isArray(response.data?.data)) {
    throw new Error("The server did not return any results");
  }
  return response.data.data as AnalysisResult[];
}

export function readApiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail.message === "string") return detail.message;
    if (!error.response) return "Could not reach DoodleMath. Check that the analysis service is running.";
    return error.message;
  }
  return error instanceof Error ? error.message : "Could not analyze the drawing";
}
