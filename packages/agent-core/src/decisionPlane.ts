/**
 * Vendor-neutral Decision Control Plane interface (120-170ms, $0 output billing).
 * Supports dedicated decision APIs (e.g., Gemini Decision 2, TypeSafe Jev, GLiDE)
 * and gracefully falls back to Tier-1 fast LLM structured outputs in BYOK mode.
 */

export interface DecisionQuestion {
  id: string;
  type: "binary" | "choice" | "score";
  prompt: string;
  options?: string[];
}

export interface DecisionResult {
  id: string;
  winner: string | boolean | number;
  confidence: number;
  probabilities?: Record<string, number>;
}

export interface DecisionInputContext {
  userOriginalIntent: string;
  textContext: string;
  imageBase64?: string;
}

export interface DecisionPlaneProvider {
  readonly kind:
    | "native_decision_api"
    | "llm_structured_fallback"
    | "local_heuristic";
  evaluate(
    input: DecisionInputContext,
    questions: DecisionQuestion[],
  ): Promise<DecisionResult[]>;
}

export class LocalHeuristicDecisionFallback implements DecisionPlaneProvider {
  readonly kind = "local_heuristic" as const;

  async evaluate(
    _input: DecisionInputContext,
    questions: DecisionQuestion[],
  ): Promise<DecisionResult[]> {
    return questions.map((q) => {
      if (q.type === "binary") {
        return { id: q.id, winner: false, confidence: 0.5 };
      }
      if (q.type === "choice") {
        return {
          id: q.id,
          winner: q.options?.[0] ?? "",
          confidence: 0.5,
        };
      }
      return { id: q.id, winner: 0, confidence: 0.5 };
    });
  }
}
