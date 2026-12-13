import { useState } from "react";
import { BrainCircuit, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { Link } from "react-router";
import { Button, Card } from "./ui";
import { supabase } from "../lib/supabase";
import { requestEarnEdAI } from "../lib/ai";

export function DashboardAiCoach() {
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "disabled">("idle");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");

  async function generate() {
    setStatus("loading");
    setError("");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setError("Please sign in again to use EarnEd AI.");
      setStatus("idle");
      return;
    }
    const { data: preference, error: preferenceError } = await supabase
      .from("ai_preferences").select("enabled").eq("user_id", userData.user.id).maybeSingle();
    if (preferenceError) {
      setError("We could not check your AI privacy setting.");
      setStatus("idle");
        return;
    }
    setChecked(true);
    if (!preference?.enabled) {
      setStatus("disabled");
      return;
    }
    try {
      const result = await requestEarnEdAI({ mode: "dashboard" });
      setAnswer(result.answer);
      setStatus("ready");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "AI recommendations are unavailable right now.");
      setStatus("idle");
    }
  }

  return (
    <section className="mt-5" aria-labelledby="ai-coach-dashboard-heading">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-dark dark:text-brand"><BrainCircuit size={19} /></span>
            <div>
              <h2 id="ai-coach-dashboard-heading" className="font-bold">AI Coach recommendations</h2>
              <p className="mt-1 text-xs text-muted">AI explanations and suggestions based on your aggregated EarnEd records.</p>
            </div>
          </div>
          <Link to="/app/ai-coach" className="text-sm font-semibold text-brand hover:underline">Open AI Coach →</Link>
        </div>
        {status === "ready" ? (
          <div className="mt-4 rounded-xl border border-line bg-soft/50 p-4">
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{answer}</p>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-line p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles size={16} className="text-brand" />
              {status === "loading" ? "Preparing your recommendations..." : status === "disabled" ? "AI Coach is currently turned off" : "Get AI-powered guidance"}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {status === "disabled"
                ? "Review the privacy details and enable AI Coach before generating recommendations."
                : "Generate a short set of suggestions from your income trends, activity, and goal progress. Nothing is sent until you choose to generate."}
            </p>
            {error && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">{error}</p>}
            {status === "disabled" ? (
              <Link to="/app/ai-coach" className="mt-3 inline-flex min-h-9 items-center rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-soft">Review AI settings</Link>
            ) : (
              <Button className="mt-3 min-h-9 px-3 text-xs" variant="secondary" onClick={() => void generate()} disabled={status === "loading"}>
                {status === "loading" ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {status === "loading" ? "Generating..." : "Generate recommendations"}
              </Button>
            )}
          </div>
        )}
      </Card>
    </section>
  );
}
