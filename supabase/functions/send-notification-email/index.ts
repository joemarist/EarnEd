import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !resendApiKey) {
      console.error("Email function is missing required server configuration.");
      return json({ error: "Email notifications are not configured yet." }, 503);
    }

    const token = authorization.slice("Bearer ".length);
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    const user = authData.user;
    if (authError || !user || !user.email || !user.email_confirmed_at) {
      return json({ error: "A signed-in account with a verified email is required." }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const notificationId = typeof body.notification_id === "string" ? body.notification_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notificationId)) return json({ error: "A valid notification_id is required." }, 400);

    const [{ data: notification, error: notificationError }, { data: preferences, error: preferencesError }] = await Promise.all([
      admin.from("notifications")
        .select("id, user_id, type, title, message, action_url, email_sent_at")
        .eq("id", notificationId)
        .eq("user_id", user.id)
        .maybeSingle(),
      admin.from("notification_preferences")
        .select("email_enabled, payday, overdue, monthly, goals, in_app_enabled")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);

    if (notificationError || preferencesError) {
      console.error("Unable to load notification or preferences.", notificationError ?? preferencesError);
      return json({ error: "We could not load your notification settings." }, 500);
    }
    if (!notification) return json({ error: "Notification not found." }, 404);
    if (notification.email_sent_at) return json({ success: true, already_sent: true });
    if (!preferences?.email_enabled || preferences[notification.type as keyof typeof preferences] !== true) {
      return json({ error: "Email notifications are disabled for this account or category." }, 403);
    }

    const title = String(notification.title);
    const message = String(notification.message);
    const safeTitle = escapeHtml(title);
    const safeMessage = escapeHtml(message).replace(/\n/g, "<br>");
    const safeActionUrl = typeof notification.action_url === "string" &&
      notification.action_url.startsWith("/app/")
      ? "https://earnedtracker.site" + notification.action_url
      : "";

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "EarnEd <notifications@earnedtracker.site>",
        to: [user.email],
        subject: title,
        text: message + (safeActionUrl ? "\n\nOpen EarnEd: " + safeActionUrl : ""),
        html: `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f4f6f8;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e9ef;border-radius:16px;padding:28px"><div style="font-size:13px;font-weight:700;letter-spacing:.08em;color:#64748b">EARNED</div><h1 style="font-size:22px;line-height:1.3;margin:18px 0 12px">${safeTitle}</h1><p style="font-size:15px;line-height:1.7;color:#475569;margin:0">${safeMessage}</p>${safeActionUrl ? `<p style="margin:24px 0 0"><a href="${safeActionUrl}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700">Open EarnEd</a></p>` : ""}<p style="font-size:12px;line-height:1.5;color:#94a3b8;margin:28px 0 0">You received this email because email notifications are enabled in your EarnEd account.</p></div></body></html>`,
      }),
    });

    const emailResult = await emailResponse.json().catch(() => ({}));
    if (!emailResponse.ok) {
      console.error("Resend rejected the email request.", emailResponse.status, emailResult);
      return json({ error: "Resend could not send this email. Please try again later." }, 502);
    }

    const { error: updateError } = await admin.from("notifications")
      .update({ email_sent_at: new Date().toISOString() })
      .eq("id", notification.id)
      .eq("user_id", user.id)
      .is("email_sent_at", null);

    if (updateError) {
      console.error("Email sent, but notification delivery status could not be saved.", updateError);
      return json({ success: true, status_saved: false });
    }

    return json({ success: true, email_id: emailResult.id ?? null });
  } catch (error) {
    console.error("Unexpected email notification error.", error);
    return json({ error: "An unexpected error occurred while sending the email." }, 500);
  }
});
