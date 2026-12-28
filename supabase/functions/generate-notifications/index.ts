import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type Workplace = {
  id: string; name: string; currency: string; archived: boolean; schedule: string;
  cutoff_rule: string; cutoff_day_of_week: number | null; pay_cycle_anchor_date: string | null;
  payday_type: "day_of_week" | "day_of_month" | "days_after_cutoff" | "no_fixed_date";
  payday_day_of_week: number | null; payday_day_of_month: number | null; payday_offset_days: number | null;
};
type DailyLog = { id: string; workplace_id: string | null; workplace: string | null; log_date: string; classes: number | null; income: number };
type Payment = { id: string; workplace_id: string | null; workplace_name: string; period_start: string; period_end: string; amount: number; currency: string };
type Goal = { id: string; title: string; target_amount: number; currency: string; start_date: string; end_date: string };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const response = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function dateString(date: Date) {
  return [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, "0"), String(date.getUTCDate()).padStart(2, "0")].join("-");
}
function utcDate(value: string) {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function addDays(value: string, days: number) {
  const date = utcDate(value); date.setUTCDate(date.getUTCDate() + days); return dateString(date);
}
function periodForDate(logDate: string, workplace: Workplace) {
  const date = utcDate(logDate);
  const schedule = workplace.schedule.trim().toLowerCase();
  if (schedule === "weekly") {
    const cutoff = workplace.cutoff_day_of_week ?? 7;
    const weekday = date.getUTCDay() || 7;
    const end = addDays(logDate, (cutoff - weekday + 7) % 7);
    return { start: addDays(end, -6), end };
  }
  if (schedule === "bi-weekly" || schedule === "biweekly") {
    if (!workplace.pay_cycle_anchor_date) return null;
    const anchor = utcDate(workplace.pay_cycle_anchor_date);
    const offset = Math.floor((date.getTime() - anchor.getTime()) / 86400000 / 14) * 14;
    const start = new Date(anchor); start.setUTCDate(start.getUTCDate() + offset);
    return { start: dateString(start), end: dateString(new Date(start.getTime() + 13 * 86400000)) };
  }
  if (schedule === "semi-monthly" || schedule === "semimonthly") {
    const y = date.getUTCFullYear(), m = date.getUTCMonth();
    return date.getUTCDate() <= 15
      ? { start: dateString(new Date(Date.UTC(y, m, 1))), end: dateString(new Date(Date.UTC(y, m, 15))) }
      : { start: dateString(new Date(Date.UTC(y, m, 16))), end: dateString(new Date(Date.UTC(y, m + 1, 0))) };
  }
  const y = date.getUTCFullYear(), m = date.getUTCMonth();
  return { start: dateString(new Date(Date.UTC(y, m, 1))), end: dateString(new Date(Date.UTC(y, m + 1, 0))) };
}
function dueDate(periodEnd: string, workplace: Workplace) {
  const end = utcDate(periodEnd), day = end.getUTCDate(), month = end.getUTCMonth(), year = end.getUTCFullYear();
  if (workplace.payday_type === "days_after_cutoff") return addDays(periodEnd, Math.max(workplace.payday_offset_days ?? 0, 0));
  if (workplace.payday_type === "day_of_week") {
    const target = workplace.payday_day_of_week ?? 5;
    const current = end.getUTCDay() || 7;
    let offset = (target - current + 7) % 7;
    if (offset === 0) offset = 7;
    return addDays(periodEnd, offset);
  }
  if (workplace.payday_type === "day_of_month") {
    const target = workplace.payday_day_of_month ?? 15;
    // Payday falls in the same month when it is on/after the period end;
    // otherwise it falls in the following month (never the previous month).
    const dueMonth = target >= day ? month : month + 1;
    const dueYear = year + Math.floor(dueMonth / 12);
    const normalizedMonth = (dueMonth + 12) % 12;
    const lastDay = new Date(Date.UTC(dueYear, normalizedMonth + 1, 0)).getUTCDate();
    return dateString(new Date(Date.UTC(dueYear, normalizedMonth, Math.min(target, lastDay))));
  }
  return periodEnd;
}
function sameWorkplace(item: { workplace_id: string | null; workplace_name?: string; workplace?: string | null }, workplace: Workplace) {
  return item.workplace_id === workplace.id || (!item.workplace_id && (item.workplace_name ?? item.workplace) === workplace.name);
}
function money(value: number, currency: string) {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value); }
  catch { return currency + " " + value.toFixed(2); }
}
function localToday(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function localMonth(timeZone: string, offset = 0) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(new Date());
  const year = Number(parts.find(p => p.type === "year")?.value);
  const month = Number(parts.find(p => p.type === "month")?.value) - 1 + offset;
  const date = new Date(Date.UTC(year, month, 1));
  return dateString(date).slice(0, 7);
}
function isoWeek(value: string) {
  const date = utcDate(value); date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return String(date.getUTCFullYear()) + "-W" + String(Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)).padStart(2, "0");
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}


type NotificationUser = {
  id: string;
  email?: string;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
};

async function processUserNotifications(
  user: NotificationUser,
  admin: ReturnType<typeof createClient>,
  resendKey: string | undefined,
) {
  const queryResults = await Promise.all([
      admin.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle(),
      admin.from("workplaces").select("id,name,currency,archived,schedule,cutoff_rule,cutoff_day_of_week,pay_cycle_anchor_date,payday_type,payday_day_of_week,payday_day_of_month,payday_offset_days").eq("user_id", user.id),
      admin.from("daily_logs").select("id,workplace_id,workplace,log_date,classes,income").eq("user_id", user.id),
      admin.from("payments").select("id,workplace_id,workplace_name,period_start,period_end,amount,currency").eq("user_id", user.id),
      admin.from("goals").select("id,title,target_amount,currency,start_date,end_date").eq("user_id", user.id),
    ]);
    const queryError = queryResults.find((result) => result.error)?.error;
    if (queryError) {
      console.error("Notification source data query failed.", queryError);
      throw new Error("Notification source data query failed.");
    }
    const [{ data: prefsRow }, { data: workplaces }, { data: logs }, { data: payments }, { data: goals }] = queryResults;
    const prefs = prefsRow ?? { in_app_enabled: true, email_enabled: false, payday: true, overdue: true, monthly: true, goals: false };
    if (!prefs.in_app_enabled && !prefs.email_enabled) return { created: 0, emailed: 0 };
    const zone = typeof user.user_metadata?.timezone === "string" ? user.user_metadata.timezone : "UTC";
    let today: string;
    try { today = localToday(zone); } catch { today = localToday("UTC"); }
    const workplaceRows = (workplaces ?? []) as Workplace[];
    const logRows = (logs ?? []) as DailyLog[];
    const paymentRows = (payments ?? []) as Payment[];
    const goalRows = (goals ?? []) as Goal[];
    const pending: Array<{type:string;title:string;message:string;action_url:string;dedupe_key:string}> = [];

    const groups = new Map<string, { workplace: Workplace; start: string; end: string; expected: number; received: number }>();
    for (const log of logRows) {
      if (Number(log.classes ?? 0) <= 0) continue;
      const workplace = workplaceRows.find(w => w.id === log.workplace_id || (!log.workplace_id && w.name === log.workplace));
      if (!workplace) continue;
      const scheduled = periodForDate(log.log_date, workplace);
      if (!scheduled) {
        const legacy = paymentRows.find(p => sameWorkplace(p, workplace) && log.log_date >= p.period_start && log.log_date <= p.period_end);
        if (legacy) {
          const key = [workplace.id, legacy.period_start, legacy.period_end].join("|");
          const group = groups.get(key) ?? { workplace, start: legacy.period_start, end: legacy.period_end, expected: 0, received: 0 };
          group.expected += Math.max(Number(log.income ?? 0), 0); groups.set(key, group);
        }
        continue;
      }
      const overlapping = paymentRows.filter(p => sameWorkplace(p, workplace) && p.period_start <= scheduled.end && p.period_end >= scheduled.start).sort((a,b)=>a.period_start.localeCompare(b.period_start));
      const covering = overlapping.find(p => log.log_date >= p.period_start && log.log_date <= p.period_end);
      let start = scheduled.start, end = scheduled.end;
      if (covering) { start = covering.period_start; end = covering.period_end; }
      else if (overlapping.length) {
        const previous = overlapping.filter(p => p.period_end < log.log_date).sort((a,b)=>b.period_end.localeCompare(a.period_end))[0];
        const next = overlapping.filter(p => p.period_start > log.log_date).sort((a,b)=>a.period_start.localeCompare(b.period_start))[0];
        if (previous) start = addDays(previous.period_end, 1);
        if (next) end = addDays(next.period_start, -1);
        if (start > end || log.log_date < start || log.log_date > end) continue;
      }
      const key = [workplace.id, start, end].join("|");
      const group = groups.get(key) ?? { workplace, start, end, expected: 0, received: 0 };
      group.expected += Math.max(Number(log.income ?? 0), 0); groups.set(key, group);
    }
    for (const payment of paymentRows) {
      const workplace = workplaceRows.find(w => w.id === payment.workplace_id) ?? workplaceRows.find(w => !payment.workplace_id && w.name === payment.workplace_name);
      if (!workplace) continue;
      const group = groups.get([workplace.id, payment.period_start, payment.period_end].join("|"));
      if (group) group.received += Number(payment.amount ?? 0);
    }

    for (const group of groups.values()) {
      const balance = Math.max(group.expected - group.received, 0);
      if (balance <= 0.005) continue;
      const due = dueDate(group.end, group.workplace);
      const key = [group.workplace.id, group.start, group.end].join(":");
      if (prefs.payday && due === addDays(today, 1)) {
        pending.push({ type:"payday", title:"Upcoming payday", message: group.workplace.name + " is expected to pay " + money(balance, group.workplace.currency || "USD") + " tomorrow for " + group.start + " – " + group.end + ".", action_url:"/app/payments", dedupe_key:"payday:" + key });
      }
      if (prefs.overdue && due < today) {
        pending.push({ type:"overdue", title:"Payment is overdue", message: group.workplace.name + " has an outstanding balance of " + money(balance, group.workplace.currency || "USD") + " for " + group.start + " – " + group.end + ".", action_url:"/app/payments", dedupe_key:"overdue:" + key });
      }
    }

    if (prefs.monthly && today.slice(8,10) === "01") {
      const month = localMonth(zone, -1), start = month + "-01";
      const endDate = new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0));
      const end = dateString(endDate);
      const totals = new Map<string, number>();
      for (const log of logRows) if (log.log_date >= start && log.log_date <= end && Number(log.classes ?? 0) > 0) {
        const workplace = workplaceRows.find(w => w.id === log.workplace_id || (!log.workplace_id && w.name === log.workplace));
        if (workplace) totals.set(workplace.currency, (totals.get(workplace.currency) ?? 0) + Number(log.income ?? 0));
      }
      if (totals.size) {
        const summary = Array.from(totals.entries()).map(([currency, amount]) => money(amount, currency)).join(" + ");
        pending.push({ type:"monthly", title:"Your monthly income summary", message:"You recorded " + summary + " in class income during " + new Date(start + "T12:00:00Z").toLocaleDateString("en-US", { month:"long", year:"numeric", timeZone:"UTC" }) + ".", action_url:"/app/reports", dedupe_key:"monthly:" + month });
      }
    }

    if (prefs.goals) {
      const week = isoWeek(today);
      for (const goal of goalRows) {
        if (goal.start_date > today || goal.end_date < today) continue;
        const earned = logRows.reduce((sum, log) => {
          if (log.log_date < goal.start_date || log.log_date > goal.end_date) return sum;
          const workplace = workplaceRows.find(w => w.id === log.workplace_id || (!log.workplace_id && w.name === log.workplace));
          return workplace?.currency === goal.currency ? sum + Number(log.income ?? 0) : sum;
        }, 0);
        const percent = Math.min(100, Math.round(earned / Number(goal.target_amount) * 100));
        pending.push({ type:"goals", title: percent >= 100 ? "Goal reached!" : "Goal progress check-in", message: percent >= 100 ? "You reached your goal: " + goal.title + "." : goal.title + " is " + percent + "% complete. You've earned " + money(earned, goal.currency) + " of " + money(Number(goal.target_amount), goal.currency) + ".", action_url:"/app/goals", dedupe_key:"goal:" + goal.id + ":" + week });
      }
    }

    console.log("Notification generation summary.", {
      userId: user.id,
      today,
      workplaceCount: workplaceRows.length,
      dailyLogCount: logRows.length,
      paymentCount: paymentRows.length,
      goalCount: goalRows.length,
      pendingCount: pending.length,
      enabled: { inApp: prefs.in_app_enabled, email: prefs.email_enabled, payday: prefs.payday, overdue: prefs.overdue, monthly: prefs.monthly, goals: prefs.goals },
    });

    let created = 0, emailed = 0;
    const attemptedEmailIds = new Set<string>();
    for (const item of pending) {
      const { data: inserted, error: insertError } = await admin.from("notifications").insert({
        user_id: user.id, type: item.type, title: item.title, message: item.message,
        action_url: item.action_url, dedupe_key: item.dedupe_key,
      }).select("id,email_sent_at").maybeSingle();

      let notification = inserted;
      if (insertError?.code === "23505") {
        // A prior email attempt may have failed after the notification row was created.
        // Reuse the existing row so the next run can retry email delivery.
        const { data: existing, error: existingError } = await admin.from("notifications")
          .select("id,email_sent_at")
          .eq("user_id", user.id)
          .eq("dedupe_key", item.dedupe_key)
          .maybeSingle();
        if (existingError) {
          console.error("Existing notification lookup failed.", existingError);
          continue;
        }
        notification = existing;
      } else if (insertError) {
        console.error("Notification insert failed.", insertError);
        continue;
      } else if (inserted) {
        created++;
      }
      if (!notification) continue;
      if (!notification.email_sent_at && prefs.email_enabled && prefs[item.type as keyof typeof prefs] === true && user.email && user.email_confirmed_at && resendKey) {
        attemptedEmailIds.add(notification.id);
        const mail = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: "EarnEd <notifications@earnedtracker.site>", to: [user.email], subject: item.title,
            text: item.message + "\n\nOpen EarnEd: https://earnedtracker.site" + item.action_url,
            html: "<!doctype html><html><body style='margin:0;padding:32px 16px;background:#f4f6f8;font-family:Arial,sans-serif;color:#172033'><div style='max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e9ef;border-radius:16px;padding:28px'><div style='font-size:13px;font-weight:700;letter-spacing:.08em;color:#64748b'>EARNED</div><h1 style='font-size:22px;line-height:1.3;margin:18px 0 12px'>" + escapeHtml(item.title) + "</h1><p style='font-size:15px;line-height:1.7;color:#475569'>" + escapeHtml(item.message) + "</p><p><a href='https://earnedtracker.site" + item.action_url + "' style='display:inline-block;padding:12px 18px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700'>Open EarnEd</a></p><p style='font-size:12px;color:#94a3b8'>Manage your notification preferences in your EarnEd account.</p></div></body></html>",
          }),
        });
        if (mail.ok) {
          await admin.from("notifications").update({ email_sent_at: new Date().toISOString() }).eq("id", notification.id).eq("user_id", user.id);
          emailed++;
        } else {
          console.error("Resend delivery failed.", mail.status, await mail.text());
        }
      }
    }
    // Retry recent notification emails that failed during an earlier scheduled run.
    // This also retries one-day payday reminders after their due date has passed.
    if (prefs.email_enabled && user.email && user.email_confirmed_at && resendKey) {
      const retryAfter = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: retryRows, error: retryError } = await admin.from("notifications")
        .select("id,type,title,message,action_url")
        .eq("user_id", user.id)
        .is("email_sent_at", null)
        .gte("created_at", retryAfter)
        .order("created_at", { ascending: false })
        .limit(25);
      if (retryError) {
        console.error("Unsent notification lookup failed.", retryError);
      } else {
        for (const retryItem of retryRows ?? []) {
          if (attemptedEmailIds.has(retryItem.id) || prefs[retryItem.type as keyof typeof prefs] !== true) continue;
          const safeActionUrl = typeof retryItem.action_url === "string" && retryItem.action_url.startsWith("/app/")
            ? retryItem.action_url
            : "/app";
          const mail = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: "EarnEd <notifications@earnedtracker.site>",
              to: [user.email],
              subject: retryItem.title,
              text: retryItem.message + "\n\nOpen EarnEd: https://earnedtracker.site" + safeActionUrl,
              html: "<!doctype html><html><body style='margin:0;padding:32px 16px;background:#f4f6f8;font-family:Arial,sans-serif;color:#172033'><div style='max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e9ef;border-radius:16px;padding:28px'><div style='font-size:13px;font-weight:700;letter-spacing:.08em;color:#64748b'>EARNED</div><h1 style='font-size:22px;line-height:1.3;margin:18px 0 12px'>" + escapeHtml(retryItem.title) + "</h1><p style='font-size:15px;line-height:1.7;color:#475569'>" + escapeHtml(retryItem.message) + "</p><p><a href='https://earnedtracker.site" + safeActionUrl + "' style='display:inline-block;padding:12px 18px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700'>Open EarnEd</a></p><p style='font-size:12px;color:#94a3b8'>Manage your notification preferences in your EarnEd account.</p></div></body></html>",
            }),
          });
          if (mail.ok) {
            await admin.from("notifications").update({ email_sent_at: new Date().toISOString() })
              .eq("id", retryItem.id).eq("user_id", user.id);
            emailed++;
          } else {
            console.error("Retry email delivery failed.", mail.status, await mail.text());
          }
        }
      }
    }
    return { created, emailed };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return response({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!url || !anon || !service) return response({ error: "Notification service is not configured." }, 503);

    // A dedicated Supabase secret API key authorizes the scheduled server-to-server call.
    // The key is stored in Vault and is never shipped to the browser or committed to GitHub.
    const apiKey = req.headers.get("apikey") ?? req.headers.get("Apikey");
    let scheduledCall = false;
    const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (apiKey && secretKeysRaw) {
      try {
        const secretKeys = JSON.parse(secretKeysRaw) as Record<string, string>;
        scheduledCall = typeof secretKeys.earned_notifications === "string"
          && apiKey === secretKeys.earned_notifications;
      } catch (error) {
        console.error("Supabase secret-key configuration could not be parsed.", error);
      }
    }

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    if (scheduledCall) {
      let page = 1;
      const perPage = 100;
      let usersProcessed = 0;
      let failedUsers = 0;
      let created = 0;
      let emailed = 0;
      while (true) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
        if (error) throw new Error("Unable to list users for scheduled notifications: " + error.message);
        const users = data.users ?? [];
        for (const user of users) {
          try {
            const result = await processUserNotifications(user, admin, resendKey);
            usersProcessed++;
            created += result.created;
            emailed += result.emailed;
          } catch (error) {
            failedUsers++;
            console.error("Scheduled notification processing failed for a user.", { userId: user.id, error });
          }
        }
        if (users.length < perPage) break;
        page++;
      }
      console.log("Scheduled notification run completed.", { usersProcessed, failedUsers, created, emailed });
      return response({ success: failedUsers === 0, mode: "scheduled", usersProcessed, failedUsers, created, emailed }, failedUsers ? 500 : 200);
    }

    // Browser calls remain user-scoped: require a real Supabase session even though
    // platform JWT verification is disabled to allow the scheduled secret-key call.
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return response({ error: "Authentication required." }, 401);
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(authHeader.slice(7));
    const user = authData.user;
    if (authError || !user) return response({ error: "Invalid session." }, 401);
    const result = await processUserNotifications(user, admin, resendKey);
    return response({ success: true, ...result });
  } catch (error) {
    console.error("Notification generation failed.", error);
    return response({ error: "Unable to generate notifications right now." }, 500);
  }
});