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
    const context = (error as Error & { context?: { json?: () => Promise<{ error?: string }> } }).context;
    if (context?.json) {
      try {
        const body = await context.json();
        if (body?.error) throw new Error(body.error);
      } catch (parseError) {
        if (parseError instanceof Error && parseError.message !== "Unexpected end of JSON input") throw parseError;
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
