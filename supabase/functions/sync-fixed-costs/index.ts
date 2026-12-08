// One-way hourly copy of TeoLoh Financial Planning into the family hub.
// The sheet is the master. This function only reads it. It never writes
// to Google. One run copies four keys, each with its own jsonb_set:
//   Saving/Spending → familyhub.state.fixedCosts
//   Saving/Spending → familyhub.state.moneyPlanned (category plan)
//   Insurance       → familyhub.state.insurance
//   Balances        → familyhub.state.netWorth (household + per person
//                     + earmarked joint funds + month movement; the
//                     Bucket List figure comes from the Household
//                     Ledger workbook when configured, see below)
// A failure in one does not skip the others. The HTTP status is 500 if
// any part failed, so the cron still shows the error. The run is
// idempotent: re-running with unchanged sheets rewrites the same
// figures (only syncedAt moves), so trigger frequency can change
// without rework.
//
// Trigger: pg_cron net.http_post, verify_jwt off, header x-webhook-secret
// equal to DB_WEBHOOK_SECRET. Schedule 0 * * * * UTC (hourly, server-side
// only — no Muse tokens; a sheet edit shows in the hub within the hour).
// The cron itself is added in the dashboard or SQL editor, not in git.
// There is no second cron for insurance, net worth or the plan.
//
// Before the first run of this version, re-apply shared/sync-fixed-costs.sql
// so set_familyhub_net_worth exists (the other two are unchanged).
//
// Required secrets, already used by the other sheet jobs:
//   GOOGLE_SERVICE_ACCOUNT_EMAIL
//   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
//   WILLOW_USER_ID
//   DB_WEBHOOK_SECRET
//   SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (injected)
// Optional, for the Bucket List figure only:
//   HOUSEHOLD_LEDGER_SHEET_ID  Household Ledger workbook id; the same
//                              service account needs reader access.
//   HOUSEHOLD_LEDGER_TAB       tab holding bucket_list_total
//                              (default "Data").
// Without HOUSEHOLD_LEDGER_SHEET_ID the previous bucketList figure on
// the hub row is preserved across runs (seeded once by hand), never
// blanked. Reader access on the sheets is enough. The TeoLoh sheet id
// is the workbook already named in family-hub/HANDOVER.md.

import { createClient } from "npm:@supabase/supabase-js@2";
import { JWT } from "npm:google-auth-library@9";
import { parseInsurance } from "./insurance.ts";
import { parseNetWorth } from "./networth.ts";
import { parseBucketList, parseFixedMonthlyExpense, parseMoneyPlanned } from "./parse.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID")!;
const WEBHOOK_SECRET = Deno.env.get("DB_WEBHOOK_SECRET")!;
const SERVICE_ACCOUNT_EMAIL = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL")!;
const SERVICE_ACCOUNT_KEY = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY")!.replace(/\\n/g, "\n");

const SHEET_ID = "1JboHp21d8kCjBpLLxrCV0Q1Ok5hgbrSLYlxK3yb4tkY";
const COSTS_TAB = "Saving/Spending";
const INSURANCE_TAB = "Insurance";
const BALANCES_TAB = "Balances";
const BALANCES_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=1365299984`;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function todaySGT(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function getAccessToken(): Promise<string> {
  const jwt = new JWT({
    email: SERVICE_ACCOUNT_EMAIL,
    key: SERVICE_ACCOUNT_KEY,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const { token } = await jwt.getAccessToken();
  if (!token) throw new Error("failed to obtain Google access token");
  return token;
}

async function readGrid(accessToken: string, tab: string, sheetId: string = SHEET_ID): Promise<unknown[][]> {
  const range = `'${tab}'`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`values.get failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return Array.isArray(data.values) ? data.values : [];
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }

  let accessToken: string;
  try {
    accessToken = await getAccessToken();
  } catch (err) {
    console.error(err instanceof Error ? err.message : "sheet auth failed");
    return new Response(`error reading sheet: ${err instanceof Error ? err.message : err}`, { status: 500 });
  }

  const asOf = todaySGT();
  const notes: string[] = [];
  let failed = false;

  try {
    const costs = parseFixedMonthlyExpense(await readGrid(accessToken, COSTS_TAB), asOf);
    const { error } = await supabase.rpc("set_familyhub_fixed_costs", {
      target_user: USER_ID,
      costs,
    });
    if (error) throw new Error(error.message);
    notes.push(`synced ${costs.items.length} fixed costs as of ${costs.asOf}`);
  } catch (err) {
    failed = true;
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    notes.push(`fixed costs failed: ${message}`);
  }

  try {
    const planned = parseMoneyPlanned(await readGrid(accessToken, COSTS_TAB), asOf, new Date().toISOString());
    const { error } = await supabase.rpc("set_familyhub_money_planned", {
      target_user: USER_ID,
      snapshot: planned,
    });
    if (error) throw new Error(error.message);
    notes.push(`synced category plan as of ${planned.asOf}`);
  } catch (err) {
    failed = true;
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    notes.push(`category plan failed: ${message}`);
  }

  try {
    const snapshot = parseInsurance(await readGrid(accessToken, INSURANCE_TAB), asOf);
    const { error } = await supabase.rpc("set_familyhub_insurance", {
      target_user: USER_ID,
      snapshot,
    });
    if (error) throw new Error(error.message);
    notes.push(`synced ${snapshot.policies.length} policies as of ${snapshot.asOf}`);
  } catch (err) {
    failed = true;
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    notes.push(`insurance failed: ${message}`);
  }

  try {
    const syncedAt = new Date().toISOString();
    const snapshot = parseNetWorth(await readGrid(accessToken, BALANCES_TAB), BALANCES_URL, syncedAt);
    const ledgerSheetId = Deno.env.get("HOUSEHOLD_LEDGER_SHEET_ID");
    if (ledgerSheetId) {
      const ledgerTab = Deno.env.get("HOUSEHOLD_LEDGER_TAB") || "Data";
      snapshot.earmarked.bucketList = parseBucketList(await readGrid(accessToken, ledgerTab, ledgerSheetId));
    }
    if (snapshot.earmarked.bucketList === null) {
      // Preserve the figure already on the hub row (hand-seeded or from
      // an earlier configured run) instead of blanking it hourly.
      const { data } = await supabase
        .from("app_state")
        .select("state")
        .eq("user_id", USER_ID)
        .eq("app", "familyhub")
        .maybeSingle();
      const previous = data?.state?.netWorth?.earmarked?.bucketList;
      if (typeof previous === "number" && Number.isFinite(previous)) {
        snapshot.earmarked.bucketList = previous;
      }
    }
    const { error } = await supabase.rpc("set_familyhub_net_worth", {
      target_user: USER_ID,
      snapshot,
    });
    if (error) throw new Error(error.message);
    // Dates only in logs, never amounts.
    notes.push(`synced net worth as of ${snapshot.asOf}`);
  } catch (err) {
    failed = true;
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    notes.push(`net worth failed: ${message}`);
  }

  return new Response(notes.join("; "), { status: failed ? 500 : 200 });
});
