import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bot, BrainCircuit, LoaderCircle, LockKeyhole, Send, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { Button, Card, PageHeader } from "../components/ui";
import { supabase } from "../lib/supabase";
import { requestEarnEdAI, type EarnEdAIMessage } from "../lib/ai";

export function AIPage() {
  const [preferenceLoaded, setPreferenceLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [messages, setMessages] = useState<EarnEdAIMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const conversationEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    async function loadPreference() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        if (active) setPreferenceLoaded(true);
        return;
      }
      const { data, error: preferenceError } = await supabase
        .from("ai_preferences")
        .select("enabled")
        .eq("user_id", userData.user.id)
        .maybeSingle();
      if (!active) return;
      if (preferenceError) setError("We could not load your AI privacy setting. Please refresh the page.");
      setEnabled(data?.enabled === true);
      setPreferenceLoaded(true);
    }
    void loadPreference();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    conversationEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  async function enableAI() {
    setSavingConsent(true);
    setError("");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setError("Please sign in again before enabling EarnEd AI.");
      setSavingConsent(false);
      return;
    }
    const { error: saveError } = await supabase.from("ai_preferences").upsert({
      user_id: userData.user.id,
      enabled: true,
      consented_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    if (saveError) {
      setError("We could not save your AI privacy choice. Please try again.");
    } else {
      setEnabled(true);
    }
    setSavingConsent(false);
  }

  async function disableAI() {
    setSavingConsent(true);
    setError("");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setError("Please sign in again before changing this setting.");
      setSavingConsent(false);
      return;
    }
    const { error: saveError } = await supabase.from("ai_preferences")
      .update({ enabled: false, updated_at: new Date().toISOString() })
      .eq("user_id", userData.user.id);
    if (saveError) setError("We could not update your AI privacy choice. Please try again.");
    else {
      setEnabled(false);
      setMessages([]);
    }
    setSavingConsent(false);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || sending || !enabled) return;
    if (message.length > 1200) {
      setError("Please keep your question under 1,200 characters.");
      return;
    }
    const history = messages.slice(-8);
    setSending(true);
    setError("");
    try {
      const result = await requestEarnEdAI({ mode: "chat", message, history });
      setMessages(current => [...current, { role: "user", content: message }, { role: "assistant", content: result.answer }]);
      setDraft("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "EarnEd AI could not answer right now.");
    } finally {
      setSending(false);
    }
  }

  function clearConversation() {
    setMessages([]);
    setError("");
  }

  return (
    <div>
      <PageHeader
        eyebrow="EarnEd assistant"
        title="AI Coach"
        description="Ask questions about your teaching income, payment records, goals, and work patterns."
        action={enabled ? (
          <Button variant="secondary" onClick={clearConversation} disabled={messages.length === 0}>
            <Trash2 size={15} /> Clear chat
          </Button>
        ) : undefined}
      />

      {!preferenceLoaded ? (
        <Card className="p-6 text-sm text-muted">Loading your AI privacy settings...</Card>
      ) : !enabled ? (
        <Card className="overflow-hidden p-5 sm:p-7">
          <div className="flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-dark dark:text-brand">
              <BrainCircuit size={24} />
            </span>
            <div>
              <h2 className="text-lg font-bold">Enable your AI Coach</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">AI is optional. You control whether EarnEd sends an income summary to an external AI provider.</p>
            </div>
          </div>
          <div className="mt-5 rounded-xl border border-line bg-soft/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={17} className="text-brand" /> What is shared when you use AI</div>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
              <li>An aggregated summary of your recent class income, payments received, class counts, and active goal progress.</li>
              <li>The question you type into the AI chat.</li>
              <li>EarnEd excludes your name, email, account identifiers, workplace names, notes, and individual transaction details from the data summary.</li>
            </ul>
          </div>
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm leading-relaxed text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
            <p className="font-semibold">External AI processing</p>
            <p className="mt-1">Your summary and chat question are sent through OpenRouter's free-model router, which may select an eligible model and provider. OpenRouter and the selected model provider process these inputs under their own terms and data practices, which may change. Do not type passwords, bank details, or other sensitive personal information. AI responses can be inaccurate, so verify important figures in your EarnEd records.</p>
          </div>
          {error && <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-300">{error}</p>}
          <Button className="mt-5 w-full sm:w-auto" onClick={() => void enableAI()} disabled={savingConsent}>
            {savingConsent ? <LoaderCircle size={16} className="animate-spin" /> : <LockKeyhole size={16} />}
            {savingConsent ? "Saving choice..." : "I understand — enable AI Coach"}
          </Button>
          <p className="mt-3 text-xs text-muted">You can turn AI off at any time from this page. Chat messages are kept only in this browser session and are not saved to your EarnEd account.</p>
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
          <Card className="flex min-h-[560px] flex-col overflow-hidden">
            <div className="flex items-center gap-3 border-b border-line p-4 sm:p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand-dark dark:text-brand"><Bot size={20} /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-bold">EarnEd Coach</h2>
                <p className="text-xs text-muted">Powered by OpenRouter free-model routing</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">AI enabled</span>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {messages.length === 0 ? (
                <div className="mx-auto flex max-w-md flex-col items-center py-12 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-brand-dark dark:text-brand"><Sparkles size={25} /></span>
                  <h3 className="mt-4 font-bold">What would you like to understand?</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">Ask about your income trends, payment records, active goals, or ways to organize your teaching workload.</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {["How is my income trending?", "How can I stay on track with my goals?", "What should I review this month?"].map(question => (
                      <button key={question} type="button" onClick={() => setDraft(question)} className="rounded-full border border-line px-3 py-2 text-xs font-medium text-muted transition hover:bg-soft hover:text-ink">{question}</button>
                    ))}
                  </div>
                </div>
              ) : messages.map((message, index) => (
                <div key={index} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                  <div className={message.role === "user" ? "max-w-[88%] rounded-2xl rounded-br-md bg-brand-dark px-4 py-3 text-sm leading-relaxed text-white dark:bg-brand dark:text-[#14200f]" : "max-w-[92%] rounded-2xl rounded-bl-md bg-soft px-4 py-3 text-sm leading-relaxed text-ink"}>
                    <p className="whitespace-pre-wrap">{message.content}</p>
                  </div>
                </div>
              ))}
              {sending && <div className="flex items-center gap-2 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" /> EarnEd Coach is thinking...</div>}
              <div ref={conversationEndRef} />
            </div>
            {error && <p role="alert" className="mx-4 text-sm text-red-600 dark:text-red-300">{error}</p>}
            <form onSubmit={sendMessage} className="border-t border-line p-3 sm:p-4">
              <div className="flex items-end gap-2">
                <textarea
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                  placeholder="Ask EarnEd Coach a question..."
                  maxLength={1200}
                  disabled={sending}
                  rows={2}
                  className="min-h-12 max-h-36 min-w-0 flex-1 resize-y rounded-xl border border-line bg-canvas px-3 py-3 text-sm text-ink outline-none placeholder:text-muted/70 focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
                <Button type="submit" className="h-12 w-12 shrink-0 px-0" disabled={sending || !draft.trim()} aria-label="Send message"><Send size={17} /></Button>
              </div>
              <p className="mt-2 text-[11px] text-muted">Avoid sharing sensitive personal or payment details. AI answers may be inaccurate.</p>
            </form>
          </Card>
          <aside className="space-y-4">
            <Card className="p-4">
              <div className="flex items-center gap-2 font-semibold"><LockKeyhole size={16} /> Your privacy</div>
              <p className="mt-2 text-xs leading-relaxed text-muted">Only aggregated summaries are sent with your question. Chat history stays in this page session and is not saved to your EarnEd account.</p>
              <p className="mt-3 text-xs leading-relaxed text-muted">You can disable AI at any time. New requests will then be blocked by the server.</p>
              <Button variant="secondary" className="mt-4 w-full" onClick={() => void disableAI()} disabled={savingConsent}>
                {savingConsent ? "Updating..." : "Disable AI Coach"}
              </Button>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 font-semibold"><Sparkles size={16} /> Helpful reminders</div>
              <ul className="mt-2 list-disc space-y-2 pl-4 text-xs leading-relaxed text-muted">
                <li>Use Reports to verify exact totals.</li>
                <li>Earned income and received payments are different.</li>
                <li>Unmatched income does not automatically mean overdue pay.</li>
                <li>AI guidance is informational, not financial or tax advice.</li>
              </ul>
            </Card>
            <p className="px-1 text-xs text-muted">Need exact records? Visit <Link to="/app/reports" className="font-semibold text-brand hover:underline">Reports</Link> or <Link to="/app/payments" className="font-semibold text-brand hover:underline">Payments</Link>.</p>
          </aside>
        </div>
      )}
    </div>
  );
}
