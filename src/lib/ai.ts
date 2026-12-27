import { supabase } from "./supabase";

export type EarnEdAIMessage = {
  role: "user" | "assistant";
  content: string;
};

type EarnEdAIResponse = {
  answer: string;
  model: string;
};

export async function requestEarnEdAI(
  payload: { mode: "dashboard" } | { mode: "chat"; message: string; history: EarnEdAIMessage[] },
): Promise<EarnEdAIResponse> {
  const { data, error } = await supabase.functions.invoke("earned-ai", { body: payload });
  if (error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body = await context.clone().json() as { error?: unknown };
        if (typeof body?.error === "string" && body.error.trim()) {
          throw new Error(body.error);
        }
      } catch (responseError) {
        if (responseError instanceof Error && responseError.message !== "Unexpected end of JSON input") {
          if (responseError.message !== error.message) throw responseError;
        }
      }
    }
    throw new Error(error.message || "EarnEd AI is temporarily unavailable.");
  }
  if (data?.error) throw new Error(String(data.error));
  if (!data?.answer || typeof data.answer !== "string") {
    throw new Error("EarnEd AI returned an invalid response. Please try again.");
  }
  return data as EarnEdAIResponse;
}
