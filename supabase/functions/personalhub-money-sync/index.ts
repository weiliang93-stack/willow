// Supabase Edge Function: refreshes the Personal Hub's Money snapshots
// (money.savings, money.bucketList, money.investments, money.miles) from
// Wei Liang's Google Sheets. Read-only on the sheets; the only thing it
// writes is the `money` key of his own personalhub row.
//
// Two ways in, same function:
//  - the daily pg_cron job personalhub-money-sync-daily (09:00 SGT) authenticates
//    with the x-webhook-secret header, exactly like the other sheet-sync
//    functions (sheet-investment-sync, household-sheet-sync);
//  - the Personal Hub's "Sync now" button calls it as the signed-in user
//    (SupaSync.invokeFunction). The Bearer token is checked here and the
//    user id must equal WILLOW_USER_ID (owner only). Because the cron job
//    has no JWT, deploy with verify_jwt = false and rely on these checks.
//    The button path is rate limited to one run a minute
//    (personalhub_money_claim); cron is not.
//
// Sources, found by label or date, never by a fixed cell:
//   savings      TeoLoh Financial Planning > Balances, WEI LIANG block, the
//                latest dated column that is filled in every row
//   bucketList   LWL Income & Expenses & Savings, latest monthly tab: the
//                "Bucket List" row under Annual Funds (fund) and under
//                Savings Breakdown (monthly amount), plus the breakdown
//                rows under the "Bucket List Fund" heading on the Saving
//                Goals tab (label-driven, see parseBucketBreakdown).
//   investments  LWL Portfolio Tracking Spreadsheet > Summary
//   miles        TeoLoh > Miles, the LWL block only
// Zhen Ling, Joint and Anya rows are never read (see parse.ts).
// An older copy of the row may still carry an `items` list: it is kept as
// it is (this function never deletes keys), and the page never shows it.
// The breakdown shown on the card is only the Saving Goals block above.
//
// Idempotent: each run builds complete snapshots and merges them with
// personalhub_money_merge (additive jsonb_set on `money`, updated_at
// bumped, every other key untouched). If one section cannot be read or
// parsed it is skipped and keeps its previous value; the others still
// update. The row is never created here. Responses and logs carry
// statuses and dates only, never figures.
//
// Required secrets (all already set for the other functions):
//   WILLOW_USER_ID, DB_WEBHOOK_SECRET, GOOGLE_SERVICE_ACCOUNT_EMAIL,
//   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
// The service account needs Viewer access on the three sheets below. Their
// ids are not secrets, but can be overridden with the optional secrets
// PERSONALHUB_TEO_SHEET_ID, PERSONALHUB_LWL_SHEET_ID and
// PERSONALHUB_PORTFOLIO_SHEET_ID.

import { createClient } from "npm:@supabase/supabase-js@2";
import { JWT } from "npm:google-auth-library@9";
import { latestMonthTab, parseBucketBreakdown, parseBucketFund, parseInvestments, parseMiles, parseSavings, type Grid } from "./parse.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const WEBHOOK_SECRET = Deno.env.get("DB_WEBHOOK_SECRET") || "";
const SERVICE_ACCOUNT_EMAIL = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL") || "";
const SERVICE_ACCOUNT_KEY = (Deno.env.get("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY") || "").replace(/\\n/g, "\n");

const TEO_SHEET_ID = (Deno.env.get("PERSONALHUB_TEO_SHEET_ID") || "1JboHp21d8kCjBpLLxrCV0Q1Ok5hgbrSLYlxK3yb4tkY").trim();
const LWL_SHEET_ID = (Deno.env.get("PERSONALHUB_LWL_SHEET_ID") || "1xd0alu-lqu2tAk4rvzNkbAphC0CkKtRLSZusE0SofLs").trim();
const PORTFOLIO_SHEET_ID = (Deno.env.get("PERSONALHUB_PORTFOLIO_SHEET_ID") || "1kfA7UZIJP825aH-03OQOV_dACghmS-9QJhgYRCBrggQ").trim();

const MIN_SECONDS_BETWEEN_MANUAL_RUNS = 60;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
}

function singaporeDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function singaporeStamp(): string {
  const d = new Date();
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+08:00`;
}

async function getAccessToken(): Promise<string> {
  const jwt = new JWT({ email: SERVICE_ACCOUNT_EMAIL, key: SERVICE_ACCOUNT_KEY, scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
  const { token } = await jwt.getAccessToken();
  if (!token) throw new Error("failed to obtain Google access token");
  return token;
}

async function getTabTitles(token: string, sheetId: string): Promise<string[]> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties.title`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`sheets.get failed (${res.status})`);
  const data = await res.json();
  return (data.sheets ?? []).map((s: any) => String(s.properties?.title ?? ""));
}

function findTitle(titles: string[], wanted: string): string {
  const t = titles.find((x) => x.trim().toLowerCase() === wanted.toLowerCase());
  if (!t) throw new Error(`no "${wanted}" tab`);
  return t;
}

async function getValues(token: string, sheetId: string, tab: string, range: string): Promise<Grid> {
  const full = `'${tab.replace(/'/g, "''")}'!${range}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(full)}?valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`values.get failed (${res.status})`);
  const data = await res.json();
  return (data.values ?? []) as Grid;
}

type SectionResult = { status: "ok" | "skipped"; note?: string; asOf?: string };

async function run(): Promise<{ money: Record<string, unknown>; sections: Record<string, SectionResult>; syncedAt: string }> {
  const syncedAt = singaporeStamp();
  const token = await getAccessToken();
  const money: Record<string, unknown> = {};
  const sections: Record<string, SectionResult> = {};

  async function section(name: string, build: () => Promise<{ value: Record<string, unknown>; asOf?: string }>) {
    try {
      const { value, asOf } = await build();
      money[name] = { ...value, syncedAt };
      sections[name] = { status: "ok", ...(asOf ? { asOf } : {}) };
    } catch (err) {
      const note = err instanceof Error ? err.message : String(err);
      console.error(`personalhub-money-sync: ${name} skipped: ${note}`);
      sections[name] = { status: "skipped", note };
    }
  }

  let teoTitles: string[] | null = null;
  const teoTabs = async () => (teoTitles ??= await getTabTitles(token, TEO_SHEET_ID));

  await section("savings", async () => {
    const tab = findTitle(await teoTabs(), "Balances");
    const s = parseSavings(await getValues(token, TEO_SHEET_ID, tab, "A1:ZZ40"));
    const { asOf, ...rest } = s;
    return { value: { source: "TeoLoh Financial Planning · Balances · WEI LIANG", asOf, ...rest }, asOf };
  });

  await section("bucketList", async () => {
    const lwlTitles = await getTabTitles(token, LWL_SHEET_ID);
    const monthTab = latestMonthTab(lwlTitles);
    if (!monthTab) throw new Error("no monthly tab in LWL Income & Expenses & Savings");
    const fund = parseBucketFund(await getValues(token, LWL_SHEET_ID, monthTab.title, "A1:J80"), monthTab.title);
    // Keep whatever else the stored key already holds (an old `items` list):
    // the merge replaces the whole bucketList object, so carry it over rather
    // than delete it. If the row can't be read, skip this card instead of
    // dropping those fields.
    const { data: row, error } = await supabase.from("app_state").select("state").eq("user_id", USER_ID).eq("app", "personalhub").maybeSingle();
    if (error || !row) throw new Error("could not read the current bucket list key");
    const existing = row.state?.money?.bucketList;
    const kept = existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {};
    // Breakdown from Saving Goals. If that tab/block cannot be read, keep
    // the earlier breakdown rather than failing the whole card: the fund
    // amounts above still update.
    let breakdown = Array.isArray(kept.breakdown) ? kept.breakdown : [];
    try {
      const goalsTab = findTitle(lwlTitles, "Saving Goals");
      breakdown = parseBucketBreakdown(await getValues(token, LWL_SHEET_ID, goalsTab, "A1:F200"));
    } catch (err) {
      console.error(`personalhub-money-sync: bucket breakdown kept from earlier copy: ${err instanceof Error ? err.message : String(err)}`);
    }
    return {
      value: {
        ...kept,
        source: "LWL Income & Expenses & Savings · monthly tab Bucket List rows + Saving Goals Bucket List Fund block",
        fund: { amount: fund.fund, month: fund.month, label: "Bucket List fund (Annual Funds)" },
        monthlyContribution: { amount: fund.monthlyContribution, month: fund.month },
        breakdown,
      },
      asOf: fund.month,
    };
  });

  await section("investments", async () => {
    const tab = findTitle(await getTabTitles(token, PORTFOLIO_SHEET_ID), "Summary");
    const inv = parseInvestments(await getValues(token, PORTFOLIO_SHEET_ID, tab, "A1:N30"));
    const asOf = singaporeDay();
    return { value: { source: "LWL Portfolio Tracking Spreadsheet · Summary", asOf, positions: inv.positions, totals: inv.totals }, asOf };
  });

  await section("miles", async () => {
    const tab = findTitle(await teoTabs(), "Miles");
    const m = parseMiles(await getValues(token, TEO_SHEET_ID, tab, "A1:E40"));
    return { value: { source: "TeoLoh Financial Planning · Miles · LWL rows", rows: m.rows, totalMiles: m.totalMiles } };
  });

  return { money, sections, syncedAt };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!USER_ID) return json(500, { error: "not configured" });

  const secret = req.headers.get("x-webhook-secret") || "";
  let mode: "cron" | "user";
  if (secret) {
    if (!WEBHOOK_SECRET || secret !== WEBHOOK_SECRET) return json(401, { error: "unauthorized" });
    mode = "cron";
  } else {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json(401, { error: "missing Authorization header" });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return json(401, { error: "not signed in" });
    if (data.user.id !== USER_ID) return json(403, { error: "not authorized" });
    mode = "user";
  }

  if (mode === "user") {
    const { data: claimed, error } = await supabase.rpc("personalhub_money_claim", { p_user_id: USER_ID, p_min_seconds: MIN_SECONDS_BETWEEN_MANUAL_RUNS });
    if (error) {
      console.error("personalhub-money-sync: claim failed:", error.message);
      return json(500, { error: "could not start a sync" });
    }
    if (!claimed) return json(429, { error: `Synced a moment ago. Try again in about ${MIN_SECONDS_BETWEEN_MANUAL_RUNS} seconds.`, retryAfter: MIN_SECONDS_BETWEEN_MANUAL_RUNS });
  }

  try {
    const { money, sections, syncedAt } = await run();
    const written = Object.keys(money);
    if (written.length) {
      const { data: ok, error } = await supabase.rpc("personalhub_money_merge", { p_user_id: USER_ID, p_money: money });
      if (error) {
        console.error("personalhub-money-sync: merge failed:", error.message);
        return json(500, { error: "could not save the snapshots", sections });
      }
      if (!ok) return json(409, { error: "the personalhub row does not exist; nothing written", sections });
    }
    const failed = Object.entries(sections).filter(([, s]) => s.status === "skipped").map(([k]) => k);
    console.log(`personalhub-money-sync (${mode}): wrote ${written.join(", ") || "nothing"}; skipped ${failed.join(", ") || "none"}`);
    return json(written.length ? 200 : 502, { ok: written.length > 0, mode, syncedAt: written.length ? syncedAt : null, sections });
  } catch (err) {
    console.error("personalhub-money-sync: failed:", err instanceof Error ? err.message : String(err));
    return json(502, { ok: false, error: err instanceof Error ? err.message : "sync failed" });
  }
});
