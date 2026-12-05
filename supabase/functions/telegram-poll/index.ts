// Supabase Edge Function: polls Telegram for new messages/button taps and
// logs entries straight into the same app_state rows the willow apps
// themselves read and write, using a fixed (single) Supabase user — this
// bot is for personal use only, not multi-user.
//
// Polls instead of receiving a Telegram webhook push — see the comment
// history on this function (or PR #64) for why: inbound webhook delivery
// from Telegram's servers was blocked at Supabase's network edge on this
// project, confirmed via an external inspector (webhook.site) receiving
// the exact same request correctly while it never reached this endpoint.
//
// Each invocation does a single quick check and exits (previously it
// looped internally for ~100s — reverted, see PR history: Supabase's
// pg_net hard-caps HTTP call timeouts at 5 seconds regardless of what's
// requested, so a cron-triggered call was never actually able to wait
// for a 100s-long response; the invocation was getting cut short every
// time). Responsiveness now comes entirely from firing the cron trigger
// itself frequently (every few seconds) via pg_cron's interval-based
// scheduling — see shared/telegram-schema.sql and the setup notes for
// the cron SQL, which has to be run directly rather than through the
// dashboard's cron-expression-only form.
//
// Required secrets:
//   TELEGRAM_BOT_TOKEN        - from @BotFather
//   TELEGRAM_CHAT_ID          - your personal chat id (messages from any other
//                               chat are silently ignored)
//   WILLOW_USER_ID            - your Supabase auth user id (Authentication > Users)
//   DB_WEBHOOK_SECRET         - the same random string used for budget-alert's
//                               Cron Job; reused here to protect this function's
//                               URL from random callers the same way
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY - auto-injected by Supabase, no
//                               need to set these yourself
//
// Requires shared/telegram-schema.sql to have been run (creates
// telegram_poll_state and telegram_session_state).
//
// IMPORTANT: Telegram will not deliver updates to getUpdates while a
// webhook is registered — call deleteWebhook once before using this.
//
// Commands (power-user, single message, logs immediately):
//   /exp <amount> [category] [payment] [note]   e.g. /exp 12.50 Food Amex lunch with team
//   /set <exercise> <weight> <reps>             e.g. /set squat 60 5
//   /diary <text>                               e.g. /diary Had a great day at the gym
//   /replied                                    GP MediList: mark a sent lead as having replied
//
// Guided flows (button taps, walks you through it):
//   /exp    - asks amount (add a note after it in the same reply if you
//             want one, e.g. "12.50 lunch with team"), then category as
//             tappable buttons, then payment method as tappable buttons
//             (pulled live from your actual expense-tracker categories
//             and cards) — logs immediately once payment is picked, no
//             separate note step
//   /set    - shows today's planned exercises (from training-app's
//             schedule, respecting day-swaps) as buttons, then which
//             set, offering "same as planned" / "same as last time"
//             quick-fill, then asks RPE. On a rest day, offers to log an
//             ad-hoc exercise instead (same as today's day-view does)
//   /help

import { createClient } from "npm:@supabase/supabase-js@2";

const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID")!;
const USER_ID = Deno.env.get("WILLOW_USER_ID")!;
const CALL_SECRET = Deno.env.get("DB_WEBHOOK_SECRET")!;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const SESSION_STALE_MS = 15 * 60 * 1000;

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Singapore local time, not UTC — Edge Functions run in UTC, and without
// this, anything logged between midnight and 8am SGT would land on the
// previous day.
function todayStr() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Monday-indexed 0-6 (matches training-app's todayIndex()), computed in
// Singapore local time.
function todaySlotIndex() {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Singapore", weekday: "short" }).format(new Date());
  const order = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return order.indexOf(weekday);
}

type Keyboard = { text: string; data: string }[][];

async function sendMessage(text: string, keyboard?: Keyboard) {
  const body: Record<string, unknown> = { chat_id: CHAT_ID, text };
  if (keyboard) {
    body.reply_markup = { inline_keyboard: keyboard.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) };
  }
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function answerCallback(callbackQueryId: string) {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackQueryId }),
  });
}

async function getAppState(app: string): Promise<any> {
  const { data, error } = await supabase.from("app_state").select("state").eq("user_id", USER_ID).eq("app", app).maybeSingle();
  if (error) throw error;
  return data?.state ?? null;
}

async function setAppState(app: string, state: unknown) {
  const { error } = await supabase
    .from("app_state")
    .upsert({ user_id: USER_ID, app, state, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// ---------------------------------------------------------------------
// Conversation session (tracks where you are in a guided /exp or /set flow)
// ---------------------------------------------------------------------

type Session = { flow: string | null; step: string | null; data: any; updatedAt: string | null };

async function getSession(): Promise<Session> {
  const { data } = await supabase.from("telegram_session_state").select("flow, step, data, updated_at").eq("id", 1).maybeSingle();
  if (!data) return { flow: null, step: null, data: {}, updatedAt: null };
  if (data.flow && data.updated_at && Date.now() - new Date(data.updated_at).getTime() > SESSION_STALE_MS) {
    return { flow: null, step: null, data: {}, updatedAt: null };
  }
  return { flow: data.flow, step: data.step, data: data.data || {}, updatedAt: data.updated_at };
}

async function setSession(flow: string | null, step: string | null, data: any) {
  await supabase
    .from("telegram_session_state")
    .upsert({ id: 1, flow, step, data, updated_at: new Date().toISOString() });
}

async function clearSession() {
  await setSession(null, null, {});
}

// ---------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------

const DEFAULT_EXPENSE_STATE = {
  cards: [],
  expenses: [],
  categories: ["Food", "Transport", "Shopping", "Bills", "Entertainment", "Other"],
  monthlyBudget: null,
};

// Pushes the expense into state, saves it, and returns the "$spent /
// $budget this month" suffix (or "" if no budget is set) — shared by
// every logging path below so the push/save/budget-line logic lives
// in one place.
async function recordExpense(state: any, amount: number, category: string, cardId: string, note: string): Promise<string> {
  state.expenses = state.expenses || [];
  state.expenses.push({ id: uid(), amount, category, cardId, date: todayStr(), note });
  await setAppState("expenses", state);

  const thisMonth = todayStr().slice(0, 7);
  const spent = state.expenses
    .filter((e: any) => e.date.slice(0, 7) === thisMonth)
    .reduce((s: number, e: any) => s + e.amount, 0);
  return typeof state.monthlyBudget === "number" ? ` — $${spent.toFixed(2)} / $${state.monthlyBudget.toFixed(2)} this month` : "";
}

// Matches the longest possible word-prefix of `words` against
// `candidates` (case-insensitive, so multi-word names like "Chase
// Sapphire" or a two-word category still match as one unit). Returns
// the canonical candidate string and the remaining words, or null.
function matchLongestPrefix(words: string[], candidates: string[]): { matched: string; rest: string[] } | null {
  for (let len = Math.min(words.length, 4); len >= 1; len--) {
    const candidate = words.slice(0, len).join(" ");
    const found = candidates.find((c) => c.toLowerCase() === candidate.toLowerCase());
    if (found) return { matched: found, rest: words.slice(len) };
  }
  return null;
}

// Immediate single-message logging: /exp <amount> [category] [payment] [note]
// `rest` is everything after the amount — greedily matched against known
// category and payment-method names (in that order) so e.g.
// "/exp 12.50 Food Amex lunch with team" resolves category=Food,
// payment=Amex, note="lunch with team". Unmatched leading words are left
// in the note rather than guessed at.
async function logExpenseOneShot(amount: number, rest: string) {
  const state = (await getAppState("expenses")) ?? { ...DEFAULT_EXPENSE_STATE };
  const categories: string[] = state.categories?.length ? state.categories : DEFAULT_EXPENSE_STATE.categories;
  const payments = paymentOptions(state);

  let words = rest.split(/\s+/).filter(Boolean);

  const catMatch = matchLongestPrefix(words, categories);
  const category = catMatch?.matched ?? categories[categories.length - 1] ?? "Other";
  if (catMatch) words = catMatch.rest;

  let cardId = "cash";
  const payMatch = matchLongestPrefix(words, payments.map((p) => p.label));
  if (payMatch) {
    words = payMatch.rest;
    cardId = payments.find((p) => p.label.toLowerCase() === payMatch.matched.toLowerCase())?.id ?? "cash";
  } else if (words[0]?.toLowerCase() === "cash") {
    words = words.slice(1);
  }

  const note = words.join(" ");
  const budgetLine = await recordExpense(state, amount, category, cardId, note);
  await sendMessage(`Logged $${amount.toFixed(2)} · ${category}${note ? ` · ${note}` : ""}${budgetLine}`);
}

function paymentOptions(state: any): { label: string; id: string }[] {
  const cards: any[] = state.cards || [];
  return [{ label: "Cash / Other", id: "cash" }, ...cards.map((c: any) => ({ label: c.name, id: c.id }))];
}

async function startExpenseFlow(amount?: number) {
  if (amount != null) {
    await promptExpenseCategory(amount, "");
  } else {
    await setSession("exp", "awaiting_amount", {});
    await sendMessage('How much did you spend? (add a note after the amount if you like, e.g. "12.50 lunch with team")');
  }
}

async function promptExpenseCategory(amount: number, note: string) {
  const state = (await getAppState("expenses")) ?? { ...DEFAULT_EXPENSE_STATE };
  const categories: string[] = state.categories?.length ? state.categories : DEFAULT_EXPENSE_STATE.categories;
  await setSession("exp", "awaiting_category", { amount, note, categories });
  const keyboard: Keyboard = [];
  for (let i = 0; i < categories.length; i += 2) {
    keyboard.push(categories.slice(i, i + 2).map((c, j) => ({ text: c, data: `exp:cat:${i + j}` })));
  }
  await sendMessage("Category?", keyboard);
}

async function promptExpensePayment(amount: number, category: string, note: string) {
  const state = (await getAppState("expenses")) ?? { ...DEFAULT_EXPENSE_STATE };
  const payments = paymentOptions(state);
  await setSession("exp", "awaiting_payment", { amount, category, note, payments });
  const keyboard: Keyboard = payments.map((p, i) => [{ text: p.label, data: `exp:pay:${i}` }]);
  await sendMessage("Payment method?", keyboard);
}

async function finishExpense(amount: number, category: string, cardId: string, cardLabel: string, note: string) {
  const state = (await getAppState("expenses")) ?? { ...DEFAULT_EXPENSE_STATE };
  const budgetLine = await recordExpense(state, amount, category, cardId, note);
  await sendMessage(
    `Logged $${amount.toFixed(2)} · ${category} · ${cardLabel}${note ? ` · ${note}` : ""}${budgetLine}`,
    [[{ text: "Log another expense", data: "exp:restart" }]]
  );
  await clearSession();
}

// ---------------------------------------------------------------------
// Training — mirrors training-app/script.js's own resolution logic
// (contentFor / exercisesFor / effectiveEx / visibleExercises / key),
// operating on the `templates` field training-app now includes in its
// synced state specifically so the bot can do this server-side.
// ---------------------------------------------------------------------

const DEFAULT_TRAINING_STATE = {
  done: {},
  actualWeight: {},
  actualReps: {},
  rpe: {},
  order: [0, 1, 2, 3, 4, 5, 6],
  log: [],
  exerciseOverrides: {},
  customExercises: {},
  deletedExercises: {},
  weekKey: null,
  restEndTime: null,
  templates: null,
};

function resolveTodayExercises(state: any) {
  const templates = state.templates;
  if (!Array.isArray(templates) || templates.length !== 7) return null; // not synced yet

  const order: number[] = Array.isArray(state.order) && state.order.length === 7 ? state.order : [0, 1, 2, 3, 4, 5, 6];
  const slotIdx = todaySlotIndex();
  const templateIdx = order[slotIdx];
  const template = templates[templateIdx];
  const focus = template?.focus ?? "Workout";

  const base = template?.exercises ?? [];
  const custom = state.customExercises?.[templateIdx] ?? [];
  const combined = [...base, ...custom];

  const overrides = state.exerciseOverrides || {};
  const deleted = state.deletedExercises || {};

  const exercises = combined
    .map((baseEx: any, exIdx: number) => {
      const override = overrides[`${templateIdx}-${exIdx}`];
      const ex = override ? { ...baseEx, ...override } : baseEx;
      return { exIdx, name: ex.name, sets: ex.sets, reps: ex.reps, weight: ex.weight || null };
    })
    .filter((_: any, exIdx: number) => !deleted[`${templateIdx}-${exIdx}`]);

  return { templateIdx, focus, exercises };
}

// Must stay in lockstep with training-app/checklist-logic.js
// checklistKey(today, templateIdx, exIdx, setIdx). Date-prefixed so a
// set logged today does not tick the same template on a later weekday.
function trainingKey(templateIdx: number, exIdx: number, setIdx: number) {
  return `${todayStr()}-${templateIdx}-${exIdx}-${setIdx}`;
}

// Most recent past log entry for this exercise+set, for the "same as
// last time" quick-fill.
function findLastLogged(state: any, exerciseName: string, setNumber: number) {
  const log: any[] = state.log || [];
  const matches = log
    .filter((e) => e.exercise === exerciseName && e.setNumber === setNumber && e.weight)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return matches.length ? matches[matches.length - 1] : null;
}

async function startSetFlow() {
  const state = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
  const resolved = resolveTodayExercises(state);

  if (!resolved) {
    await sendMessage(
      "Can't see today's plan yet — open training-app once on your phone so it syncs your workout schedule to the cloud, then try /set again."
    );
    return;
  }

  if (resolved.exercises.length === 0) {
    await setSession("set", "rest_day_offer", {});
    await sendMessage(`Rest day — no workout scheduled (${resolved.focus}).`, [
      [{ text: "Log an exercise anyway", data: "set:adhoc_start" }],
    ]);
    return;
  }

  await promptExercisePicker(resolved.templateIdx, resolved.focus, resolved.exercises);
}

async function promptExercisePicker(templateIdx: number, focus: string, exercises: any[]) {
  await setSession("set", "awaiting_exercise", { templateIdx, focus, exercises });
  const keyboard: Keyboard = exercises.map((ex, i) => [
    { text: `${ex.name} — ${ex.sets}×${ex.reps}`, data: `set:ex:${i}` },
  ]);
  await sendMessage(`${focus} — pick an exercise:`, keyboard);
}

async function promptSetPicker(templateIdx: number, focus: string, exercises: any[], exIdx: number) {
  const ex = exercises.find((e: any) => e.exIdx === exIdx);
  await setSession("set", "awaiting_set", { templateIdx, focus, exercises, exIdx });
  const keyboard: Keyboard = [];
  for (let i = 1; i <= ex.sets; i++) keyboard.push([{ text: `Set ${i}`, data: `set:setnum:${i}` }]);
  await sendMessage(`${ex.name} (${ex.sets}×${ex.reps}) — which set?`, keyboard);
}

async function promptWeightReps(templateIdx: number, focus: string, exercises: any[], exIdx: number, setNumber: number) {
  const ex = exercises.find((e: any) => e.exIdx === exIdx);
  const trainingState = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
  const last = findLastLogged(trainingState, ex.name, setNumber);

  await setSession("set", "awaiting_weight_reps", { templateIdx, focus, exercises, exIdx, setNumber });

  // Each shortcut gets its own row — putting them side by side crams two
  // long labels into half-width buttons and Telegram truncates the text.
  const rows: Keyboard = [];
  if (ex.weight && ex.reps) rows.push([{ text: `Same as planned (${ex.weight}, ${ex.reps} reps)`, data: "set:wr:planned" }]);
  if (last) {
    const lastRpe = last.rpe ? ` RPE ${last.rpe}` : "";
    rows.push([{ text: `Same as last time (${last.weight}kg × ${last.reps})${lastRpe}`, data: "set:wr:last" }]);
  }

  await sendMessage(
    `${ex.name} Set ${setNumber} — send weight and reps (e.g. "60 5")${rows.length ? ", or tap a shortcut:" : ""}`,
    rows.length ? rows : undefined
  );
}

async function promptRpe(sessionData: any, weight: string, reps: string) {
  await setSession("set", "awaiting_rpe", { ...sessionData, weight, reps });

  let hint = "";
  const ex = sessionData.exercises?.find((e: any) => e.exIdx === sessionData.exIdx);
  if (ex) {
    const trainingState = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
    const last = findLastLogged(trainingState, ex.name, sessionData.setNumber);
    if (last?.rpe) hint = ` (last time: RPE ${last.rpe})`;
  }

  await sendMessage(`RPE?${hint} (1-10, or tap Skip)`, [[{ text: "Skip", data: "set:rpe_skip" }]]);
}

async function finishSet(sessionData: any, weight: string, reps: string, rpe: string) {
  const { templateIdx, focus, exercises, exIdx, setNumber } = sessionData;
  const ex = exercises.find((e: any) => e.exIdx === exIdx);
  const state = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };

  const k = trainingKey(templateIdx, exIdx, setNumber - 1);
  state.done = state.done || {};
  state.actualWeight = state.actualWeight || {};
  state.actualReps = state.actualReps || {};
  state.rpe = state.rpe || {};
  state.log = state.log || [];

  state.done[k] = true;
  state.actualWeight[k] = weight;
  state.actualReps[k] = reps;
  if (rpe) state.rpe[k] = rpe;

  state.log.push({
    id: uid(),
    date: todayStr(),
    templateIdx,
    day: "Bot",
    dayFull: "Logged via Telegram",
    focus,
    exIdx,
    exercise: ex.name,
    setNumber,
    weight,
    reps,
    rpe,
  });

  await setAppState("training", state);
  await sendMessage(`Logged ${ex.name} Set ${setNumber}: ${weight}kg × ${reps}${rpe ? ` · RPE ${rpe}` : ""}`, [
    [
      { text: "Log another set", data: "set:cont_same" },
      { text: "Different exercise", data: "set:cont_new" },
    ],
    [{ text: "Done", data: "set:cont_done" }],
  ]);
  // Keep exIdx around so "Log another set" (set:cont_same) knows which
  // exercise to return the set-picker for.
  await setSession("set", "awaiting_continuation", { templateIdx, focus, exercises, exIdx });
}

// Ad-hoc (rest day) logging — appends to the log only, same as the old
// single-message /set path, since there's no template slot to address.
async function finishAdhocSet(exerciseName: string, weight: string, reps: string, rpe: string) {
  const state = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
  state.log = state.log || [];
  state.log.push({
    id: uid(),
    date: todayStr(),
    templateIdx: -1,
    day: "Bot",
    dayFull: "Logged via Telegram",
    focus: "Quick log",
    exIdx: -1,
    exercise: exerciseName,
    setNumber: 1,
    weight,
    reps,
    rpe,
  });
  await setAppState("training", state);
  await sendMessage(`Logged ${exerciseName}: ${weight}kg × ${reps}${rpe ? ` · RPE ${rpe}` : ""}`);
  await clearSession();
}

// Immediate single-message logging: /set <exercise> <weight> <reps>
async function logSetOneShot(exercise: string, weight: string, reps: string) {
  const state = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
  state.log = state.log || [];
  state.log.push({
    id: uid(),
    date: todayStr(),
    templateIdx: -1,
    day: "Bot",
    dayFull: "Logged via Telegram",
    focus: "Quick log",
    exIdx: -1,
    exercise,
    setNumber: 1,
    weight,
    reps,
    rpe: "",
  });
  await setAppState("training", state);
  await sendMessage(`Logged ${exercise}: ${weight}kg × ${reps}`);
}

// ---------------------------------------------------------------------
// Diary
// ---------------------------------------------------------------------

async function logDiaryEntry(text: string) {
  const state = (await getAppState("diary")) ?? { entries: [] };
  state.entries = state.entries || [];

  const now = new Date().toISOString();
  const firstLineBreak = text.indexOf("\n");
  const title = firstLineBreak === -1 ? text.slice(0, 60) : text.slice(0, firstLineBreak);

  state.entries.push({ id: uid(), date: todayStr(), title, body: text, attachments: [], createdAt: now, updatedAt: now });
  await setAppState("diary", state);
  await sendMessage(`Diary entry added for ${todayStr()}`);
}

// ---------------------------------------------------------------------
// Job-posting watcher — scans messages in any group/channel this bot has
// been added to (never your own DM with it) for keyword matches, and
// alerts you here. Requires group privacy mode disabled via @BotFather
// (see setup notes) so the bot actually receives regular group messages,
// not just ones that @-mention it.
// ---------------------------------------------------------------------

async function getJobKeywords(): Promise<string[]> {
  const { data } = await supabase.from("telegram_job_watch").select("keywords").eq("id", 1).maybeSingle();
  return data?.keywords ?? [];
}

async function setJobKeywords(keywords: string[]) {
  await supabase.from("telegram_job_watch").upsert({ id: 1, keywords, updated_at: new Date().toISOString() });
}

async function addJobKeyword(keyword: string) {
  const keywords = await getJobKeywords();
  if (keywords.some((k) => k.toLowerCase() === keyword.toLowerCase())) {
    await sendMessage(`Already watching for "${keyword}".`);
    return;
  }
  keywords.push(keyword);
  await setJobKeywords(keywords);
  await sendMessage(`Added "${keyword}". Watching for: ${keywords.join(", ")}`);
}

async function removeJobKeyword(keyword: string) {
  const keywords = await getJobKeywords();
  const next = keywords.filter((k) => k.toLowerCase() !== keyword.toLowerCase());
  if (next.length === keywords.length) {
    await sendMessage(`Wasn't watching for "${keyword}".`);
    return;
  }
  await setJobKeywords(next);
  await sendMessage(next.length ? `Removed "${keyword}". Watching for: ${next.join(", ")}` : `Removed "${keyword}". No keywords left.`);
}

async function listJobKeywords() {
  const keywords = await getJobKeywords();
  await sendMessage(keywords.length ? `Watching for: ${keywords.join(", ")}` : "No keywords set. Add one with /addkeyword <text>");
}

// Block list — phrases that suppress a job match even when a keyword hits
// (e.g. a company that already rejected you). Stored in its own column,
// read separately, so a missing column (migration not run yet) just means
// "nothing blocked" instead of breaking keyword matching.
async function getBlockedPhrases(): Promise<string[]> {
  const { data } = await supabase.from("telegram_job_watch").select("blocked_keywords").eq("id", 1).maybeSingle();
  return data?.blocked_keywords ?? [];
}

async function setBlockedPhrases(blocked: string[]): Promise<boolean> {
  const { error } = await supabase
    .from("telegram_job_watch")
    .upsert({ id: 1, blocked_keywords: blocked, updated_at: new Date().toISOString() });
  if (error) {
    console.error("setBlockedPhrases failed", error);
    await sendMessage("Couldn't save the block list — has the blocked_keywords column been added? (see shared/telegram-schema.sql)");
    return false;
  }
  return true;
}

async function addBlockedPhrase(phrase: string) {
  const blocked = await getBlockedPhrases();
  if (blocked.some((b) => b.toLowerCase() === phrase.toLowerCase())) {
    await sendMessage(`Already blocking "${phrase}".`);
    return;
  }
  blocked.push(phrase);
  if (await setBlockedPhrases(blocked)) await sendMessage(`Blocked "${phrase}". Blocking: ${blocked.join(", ")}`);
}

async function removeBlockedPhrase(phrase: string) {
  const blocked = await getBlockedPhrases();
  const next = blocked.filter((b) => b.toLowerCase() !== phrase.toLowerCase());
  if (next.length === blocked.length) {
    await sendMessage(`"${phrase}" wasn't blocked.`);
    return;
  }
  if (await setBlockedPhrases(next)) {
    await sendMessage(next.length ? `Unblocked "${phrase}". Blocking: ${next.join(", ")}` : `Unblocked "${phrase}". Nothing blocked now.`);
  }
}

async function listBlockedPhrases() {
  const blocked = await getBlockedPhrases();
  await sendMessage(blocked.length ? `Blocking: ${blocked.join(", ")}` : "Nothing blocked. Add one with /block <text>");
}

// Deep link to jump straight to the matched message, where Telegram's
// link format allows it (public chats with a @username, or supergroups
// via their internal /c/ link — regular private groups without a
// username can't be linked to directly).
function buildMessageLink(message: any): string | null {
  const chat = message.chat;
  if (chat.username) return `https://t.me/${chat.username}/${message.message_id}`;
  if (typeof chat.id === "number" && chat.id < 0) {
    const internalId = String(chat.id).replace(/^-100/, "");
    if (internalId !== String(chat.id)) return `https://t.me/c/${internalId}/${message.message_id}`;
  }
  return null;
}

// A keyword right after a negation ("No telemedicine.", "not remote",
// "nor ACLS", "without a telemed component") is the post ruling it out,
// not offering it — so only count occurrences that aren't negated.
const NEGATION_BEFORE = /\b(?:no|not|nor|without|non)[\s-]+(?:(?:a|an|any)\s+)?$/;

function hasUnnegatedHit(lower: string, keyword: string): boolean {
  const k = keyword.toLowerCase();
  for (let i = lower.indexOf(k); i !== -1; i = lower.indexOf(k, i + 1)) {
    if (!NEGATION_BEFORE.test(lower.slice(Math.max(0, i - 30), i))) return true;
  }
  return false;
}

async function checkJobKeywords(message: any) {
  if (!message || typeof message.text !== "string") return;
  if (String(message.chat.id) === CHAT_ID) return; // never scan your own DM with the bot

  const keywords = await getJobKeywords();
  if (keywords.length === 0) return;

  const lower = message.text.toLowerCase();
  const matched = keywords.filter((k) => hasUnnegatedHit(lower, k));
  if (matched.length === 0) return;

  // Also match the sender: a post's company name often only appears in
  // Telegram's link preview (not in message.text), but the poster's name or
  // @username (e.g. "DARosterTeam") is always on the message.
  const blocked = await getBlockedPhrases();
  const sender = [message.from?.first_name, message.from?.last_name, message.from?.username, message.sender_chat?.title, message.sender_chat?.username]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (blocked.some((b) => (lower + "\n" + sender).includes(b.toLowerCase()))) return;

  const chatTitle = message.chat.title || message.chat.username || "a monitored chat";
  const link = buildMessageLink(message);
  const snippet = message.text.length > 500 ? `${message.text.slice(0, 500)}…` : message.text;

  await sendMessage(
    `Job match in ${chatTitle} (matched: ${matched.join(", ")}):\n\n${snippet}${link ? `\n\n${link}` : ""}`
  );
}

// ---------------------------------------------------------------------
// GP MediList outreach — locum-group post capture + digest buttons.
//
// captureGroupPost saves every text/caption message from any group or
// channel this bot is in (never the owner's own DM) into locum_posts, with
// the poster's real Telegram user id and message id — the one thing Beeper
// can't provide. The daily outreach Claude task reads that table to find
// clinic owners/admins posting locum slots, and the outreach-digest function
// forwards their original post back into this chat with a drafted message.
// Its ✅ Sent / Skip buttons (callback "out:<action>:<tg_user_id>") are
// handled by handleOutreachCallback. See shared/outreach-schema.sql.
//
// Reply tracking: once a lead is marked Sent, its card gets a 💬 Replied
// button (and /replied lists sent leads for older cards). Tapping it sets
// replied_at + followup_state='needs_draft' so the daily Claude task drafts a
// warm follow-up; the bot then asks for an optional one-line note (reply to
// the prompt) saved to reply_note. Follow-up cards (delivered by
// outreach-digest) have ✅ Followed up / ⏭ Skip buttons (out:fsent / out:fskip).
// Capture failures are logged, never thrown, so they can't stall polling.
// ---------------------------------------------------------------------

async function captureGroupPost(message: any) {
  try {
    if (!message?.chat || String(message.chat.id) === CHAT_ID || message.chat.type === "private") return;
    const text =
      typeof message.text === "string" ? message.text : typeof message.caption === "string" ? message.caption : null;
    if (!text) return;
    const from = message.from;
    const senderName = from
      ? [from.first_name, from.last_name].filter(Boolean).join(" ")
      : message.sender_chat?.title ?? null;
    const { error } = await supabase.from("locum_posts").upsert(
      {
        chat_id: message.chat.id,
        chat_title: message.chat.title ?? message.chat.username ?? null,
        message_id: message.message_id,
        // Anonymous admins post as GroupAnonymousBot (is_bot) + sender_chat.
        tg_user_id: from && !from.is_bot ? from.id : null,
        username: from && !from.is_bot ? from.username ?? null : null,
        sender_name: senderName,
        sender_chat_id: message.sender_chat?.id ?? null,
        text,
        has_media: !!(message.photo || message.document || message.video),
        posted_at: new Date(message.date * 1000).toISOString(),
        link: buildMessageLink(message),
      },
      { onConflict: "chat_id,message_id", ignoreDuplicates: true }
    );
    if (error) console.error("captureGroupPost", error);
  } catch (err) {
    console.error("captureGroupPost", err);
  }
}

async function setOutreachButtons(messageId: number, rows: { text: string; data: string }[][]) {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/editMessageReplyMarkup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      message_id: messageId,
      reply_markup: { inline_keyboard: rows.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) },
    }),
  });
}

const sentButtons = (id: number) => [
  [{ text: "✅ Logged as sent · undo", data: `out:undo:${id}` }],
  [{ text: "💬 They replied", data: `out:rep:${id}` }],
];
const followupButtons = (id: number) => [
  [
    { text: "✅ Followed up", data: `out:fsent:${id}` },
    { text: "⏭ Skip", data: `out:fskip:${id}` },
  ],
];

// Marks a lead as having replied and asks (optionally) for a one-line note.
// Reply-to-message matching on the "[#<id>]" tag saves the note (see
// handleOutreachNote).
async function markReplied(tgUserId: number, now: string) {
  const { data: row } = await supabase.from("outreach_contacts").select("status, sender_name, clinic").eq("tg_user_id", tgUserId).maybeSingle();
  if (!row) return;
  const update: Record<string, unknown> = {
    replied_at: now,
    followup_state: "needs_draft",
    followup_kind: "warm",
    updated_at: now,
  };
  if (row.status === "digested") {
    update.status = "sent";
    update.sent_at = now;
  }
  await supabase.from("outreach_contacts").update(update).eq("tg_user_id", tgUserId);
  const label = row.clinic || row.sender_name || "this lead";
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text: `💬 Logged — ${label} replied. A follow-up draft will arrive in tomorrow's digest.\n\nOptional: reply to this message with a line on what they said (e.g. "asked about pricing", "wants a demo") so the draft fits. [#${tgUserId}]`,
      reply_markup: { force_reply: true, selective: true, input_field_placeholder: "What did they say?" },
    }),
  });
}

// Saves the optional one-line note when you reply to a "💬 Logged" prompt.
async function handleOutreachNote(message: any): Promise<boolean> {
  const replyText: string | undefined = message.reply_to_message?.text;
  if (!replyText || !replyText.startsWith("💬 Logged")) return false;
  const m = replyText.match(/\[#(\d+)\]\s*$/);
  if (!m) return false;
  const tgUserId = Number(m[1]);
  const note = String(message.text).trim().slice(0, 500);
  const { error } = await supabase
    .from("outreach_contacts")
    .update({ reply_note: note, updated_at: new Date().toISOString() })
    .eq("tg_user_id", tgUserId);
  await sendMessage(error ? "Couldn't save that note." : "📝 Noted — it'll shape the follow-up draft.");
  return true;
}

// /replied — lists leads marked sent that haven't been marked replied, so
// older cards (that predate the 💬 button) can still be flagged.
async function listRepliable() {
  const { data } = await supabase
    .from("outreach_contacts")
    .select("tg_user_id, sender_name, clinic, org")
    .eq("status", "sent")
    .is("replied_at", null)
    .order("sent_at", { ascending: false })
    .limit(40);
  if (!data || data.length === 0) {
    await sendMessage("No sent leads waiting to be marked as replied.");
    return;
  }
  const keyboard: Keyboard = data.map((c: any) => [
    { text: String(c.clinic || c.org || c.sender_name || c.tg_user_id).slice(0, 60), data: `out:repl:${c.tg_user_id}` },
  ]);
  await sendMessage("Tap each lead who replied to you (most recent first):", keyboard);
}

async function handleOutreachCallback(cq: any) {
  try {
    if (!cq.message || String(cq.message.chat.id) !== CHAT_ID) return;
    const [, action, idStr] = String(cq.data).split(":");
    const tgUserId = Number(idStr);
    if (!Number.isFinite(tgUserId)) return;
    const now = new Date().toISOString();
    const msgId = cq.message.message_id;

    if (action === "sent" || action === "skip") {
      await supabase
        .from("outreach_contacts")
        .update(action === "sent" ? { status: "sent", sent_at: now, updated_at: now } : { status: "skipped", updated_at: now })
        .eq("tg_user_id", tgUserId);
      await setOutreachButtons(
        msgId,
        action === "sent" ? sentButtons(tgUserId) : [[{ text: "⏭ Skipped · undo", data: `out:undo:${tgUserId}` }]]
      );
    } else if (action === "undo") {
      await supabase
        .from("outreach_contacts")
        .update({ status: "digested", sent_at: null, replied_at: null, followup_state: null, followup_kind: null, updated_at: now })
        .eq("tg_user_id", tgUserId);
      await setOutreachButtons(msgId, [
        [
          { text: "✅ Sent", data: `out:sent:${tgUserId}` },
          { text: "⏭ Skip", data: `out:skip:${tgUserId}` },
        ],
      ]);
    } else if (action === "rep") {
      await markReplied(tgUserId, now);
      await setOutreachButtons(msgId, [[{ text: "💬 Replied logged · undo", data: `out:unrep:${tgUserId}` }]]);
    } else if (action === "repl") {
      // From the /replied list: don't touch the list message's buttons.
      await markReplied(tgUserId, now);
    } else if (action === "unrep") {
      await supabase
        .from("outreach_contacts")
        .update({ replied_at: null, reply_note: null, followup_state: null, followup_kind: null, updated_at: now })
        .eq("tg_user_id", tgUserId)
        .in("followup_state", ["needs_draft", "pending_send"]);
      await supabase.from("outreach_contacts").update({ replied_at: null, updated_at: now }).eq("tg_user_id", tgUserId).is("followup_state", null);
      await setOutreachButtons(msgId, sentButtons(tgUserId));
    } else if (action === "fsent") {
      const { data: row } = await supabase.from("outreach_contacts").select("followup_state, followup_count").eq("tg_user_id", tgUserId).maybeSingle();
      await supabase
        .from("outreach_contacts")
        .update({
          followup_state: "done",
          followup_sent_at: now,
          followup_count: row?.followup_state === "done" ? row.followup_count : (row?.followup_count ?? 0) + 1,
          updated_at: now,
        })
        .eq("tg_user_id", tgUserId);
      await setOutreachButtons(msgId, [
        [{ text: "✅ Follow-up logged · undo", data: `out:fundo:${tgUserId}` }],
        [{ text: "💬 They replied again", data: `out:rep:${tgUserId}` }],
      ]);
    } else if (action === "fskip") {
      await supabase.from("outreach_contacts").update({ followup_state: "skipped", updated_at: now }).eq("tg_user_id", tgUserId);
      await setOutreachButtons(msgId, [[{ text: "⏭ Skipped · undo", data: `out:fundo:${tgUserId}` }]]);
    } else if (action === "fundo") {
      const { data: row } = await supabase.from("outreach_contacts").select("followup_state, followup_count").eq("tg_user_id", tgUserId).maybeSingle();
      await supabase
        .from("outreach_contacts")
        .update({
          followup_state: "delivered",
          followup_sent_at: null,
          followup_count: row?.followup_state === "done" ? Math.max(0, (row.followup_count ?? 1) - 1) : (row?.followup_count ?? 0),
          updated_at: now,
        })
        .eq("tg_user_id", tgUserId);
      await setOutreachButtons(msgId, followupButtons(tgUserId));
    }
  } catch (err) {
    console.error("handleOutreachCallback", err);
  } finally {
    await answerCallback(cq.id);
  }
}

// ---------------------------------------------------------------------
// Command parsing
// ---------------------------------------------------------------------

type ParsedCommand =
  | { kind: "expense"; amount: number; rest: string }
  | { kind: "expense_flow"; amount?: number }
  | { kind: "set"; exercise: string; weight: string; reps: string }
  | { kind: "set_flow" }
  | { kind: "diary"; text: string }
  | { kind: "add_keyword"; keyword: string }
  | { kind: "remove_keyword"; keyword: string }
  | { kind: "list_keywords" }
  | { kind: "block"; phrase: string }
  | { kind: "unblock"; phrase: string }
  | { kind: "list_blocked" }
  | { kind: "replied" }
  | { kind: "help" }
  | { kind: "unknown" };

function parseCommand(text: string): ParsedCommand {
  const trimmed = text.trim();

  const expFullMatch = trimmed.match(/^\/exp(?:ense)?\s+\$?([\d.]+)\s+(.+)$/is);
  if (expFullMatch) {
    return { kind: "expense", amount: parseFloat(expFullMatch[1]), rest: expFullMatch[2].trim() };
  }
  const expAmountOnlyMatch = trimmed.match(/^\/exp(?:ense)?\s+\$?([\d.]+)\s*$/i);
  if (expAmountOnlyMatch) return { kind: "expense_flow", amount: parseFloat(expAmountOnlyMatch[1]) };
  if (/^\/exp(?:ense)?\s*$/i.test(trimmed)) return { kind: "expense_flow" };

  const setFullMatch = trimmed.match(/^\/set\s+(\S+)\s+([\d.]+)\s+(\d+)\s*$/i);
  if (setFullMatch) return { kind: "set", exercise: setFullMatch[1], weight: setFullMatch[2], reps: setFullMatch[3] };
  if (/^\/set\s*$/i.test(trimmed)) return { kind: "set_flow" };

  const diaryMatch = trimmed.match(/^\/diary\s+([\s\S]+)$/i);
  if (diaryMatch) return { kind: "diary", text: diaryMatch[1].trim() };

  const addKeywordMatch = trimmed.match(/^\/addkeyword\s+([\s\S]+)$/i);
  if (addKeywordMatch) return { kind: "add_keyword", keyword: addKeywordMatch[1].trim() };

  const removeKeywordMatch = trimmed.match(/^\/removekeyword\s+([\s\S]+)$/i);
  if (removeKeywordMatch) return { kind: "remove_keyword", keyword: removeKeywordMatch[1].trim() };

  if (/^\/keywords\s*$/i.test(trimmed)) return { kind: "list_keywords" };

  if (/^\/replied\s*$/i.test(trimmed)) return { kind: "replied" };

  const blockMatch = trimmed.match(/^\/block\s+([\s\S]+)$/i);
  if (blockMatch) return { kind: "block", phrase: blockMatch[1].trim() };

  const unblockMatch = trimmed.match(/^\/unblock\s+([\s\S]+)$/i);
  if (unblockMatch) return { kind: "unblock", phrase: unblockMatch[1].trim() };

  if (/^\/blocked\s*$/i.test(trimmed)) return { kind: "list_blocked" };

  if (/^\/help/i.test(trimmed)) return { kind: "help" };

  return { kind: "unknown" };
}

const HELP_TEXT = [
  "Commands:",
  "/exp <amount> [category] [payment] [note] — log instantly, e.g. /exp 12.50 Food Amex lunch",
  '/exp — guided: amount (add a note after it, e.g. "12.50 lunch"), then tap category, then tap payment method',
  "/set <exercise> <weight> <reps> — log instantly, e.g. /set squat 60 5",
  "/set — guided: today's planned exercises as buttons, then which set, then weight/reps/RPE",
  "/diary <text> — e.g. /diary Had a great day at the gym",
  "/addkeyword <text> — watch group/channel chats for this, e.g. /addkeyword frontend engineer",
  "/removekeyword <text> — stop watching for it",
  "/keywords — list what you're watching for",
  "/block <text> — never alert on job posts containing this, e.g. /block doctor anywhere",
  "/unblock <text> — stop blocking it",
  "/blocked — list blocked phrases",
  "/replied — GP MediList: mark which sent leads replied to you",
].join("\n");

// ---------------------------------------------------------------------
// Update handling
// ---------------------------------------------------------------------

async function handleCommand(parsed: ParsedCommand) {
  switch (parsed.kind) {
    case "expense":
      await clearSession();
      await logExpenseOneShot(parsed.amount, parsed.rest);
      break;
    case "expense_flow":
      await startExpenseFlow(parsed.amount);
      break;
    case "set":
      await clearSession();
      await logSetOneShot(parsed.exercise, parsed.weight, parsed.reps);
      break;
    case "set_flow":
      await startSetFlow();
      break;
    case "diary":
      await clearSession();
      await logDiaryEntry(parsed.text);
      break;
    case "add_keyword":
      await addJobKeyword(parsed.keyword);
      break;
    case "remove_keyword":
      await removeJobKeyword(parsed.keyword);
      break;
    case "list_keywords":
      await listJobKeywords();
      break;
    case "replied":
      await listRepliable();
      break;
    case "block":
      await addBlockedPhrase(parsed.phrase);
      break;
    case "unblock":
      await removeBlockedPhrase(parsed.phrase);
      break;
    case "list_blocked":
      await listBlockedPhrases();
      break;
    case "help":
      await sendMessage(HELP_TEXT);
      break;
    default:
      await sendMessage(`Didn't recognize that.\n\n${HELP_TEXT}`);
  }
}

async function handleFlowMessage(session: Session, text: string) {
  const trimmed = text.trim();

  if (session.flow === "exp") {
    if (session.step === "awaiting_amount") {
      const match = trimmed.match(/^\$?([\d.]+)\s*(.*)$/s);
      const amount = match ? parseFloat(match[1]) : NaN;
      if (!Number.isFinite(amount) || amount <= 0) {
        await sendMessage('That doesn\'t look like an amount — try again, e.g. "12.50" or "$12.50 lunch with team"');
        return;
      }
      await promptExpenseCategory(amount, match![2].trim());
      return;
    }
  }

  if (session.flow === "set") {
    if (session.step === "awaiting_weight_reps") {
      const match = trimmed.match(/^([\d.]+)\s+(\d+)$/);
      if (!match) {
        await sendMessage('Send weight and reps like "60 5", or tap a shortcut above.');
        return;
      }
      await promptRpe(session.data, match[1], match[2]);
      return;
    }
    if (session.step === "awaiting_rpe") {
      const { weight, reps } = session.data;
      await finishSet(session.data, weight, reps, trimmed);
      return;
    }
    if (session.step === "awaiting_adhoc_name") {
      await setSession("set", "awaiting_adhoc_weight_reps", { exerciseName: trimmed });
      await sendMessage(`${trimmed} — send weight and reps (e.g. "60 5")`);
      return;
    }
    if (session.step === "awaiting_adhoc_weight_reps") {
      const match = trimmed.match(/^([\d.]+)\s+(\d+)$/);
      if (!match) {
        await sendMessage('Send weight and reps like "60 5".');
        return;
      }
      await setSession("set", "awaiting_adhoc_rpe", { ...session.data, weight: match[1], reps: match[2] });
      const trainingState = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
      const lastAdhoc = findLastLogged(trainingState, session.data.exerciseName, 1);
      const adhocHint = lastAdhoc?.rpe ? ` (last time: RPE ${lastAdhoc.rpe})` : "";
      await sendMessage(`RPE?${adhocHint} (1-10, or tap Skip)`, [[{ text: "Skip", data: "set:adhoc_rpe_skip" }]]);
      return;
    }
    if (session.step === "awaiting_adhoc_rpe") {
      const { exerciseName, weight, reps } = session.data;
      await finishAdhocSet(exerciseName, weight, reps, trimmed);
      return;
    }
  }

  // No matching flow step for free text — nudge toward /help.
  await sendMessage(`Not sure what to do with that.\n\n${HELP_TEXT}`);
}

async function handleMessage(message: any) {
  if (!message || typeof message.text !== "string") return;
  if (String(message.chat.id) !== CHAT_ID) return;

  const parsed = parseCommand(message.text);
  try {
    if (message.reply_to_message && (await handleOutreachNote(message))) return;
    if (parsed.kind !== "unknown") {
      await handleCommand(parsed);
      return;
    }
    const session = await getSession();
    if (session.flow) {
      await handleFlowMessage(session, message.text);
    } else {
      await sendMessage(`Didn't recognize that.\n\n${HELP_TEXT}`);
    }
  } catch (err) {
    console.error(err);
    await sendMessage(`Something went wrong: ${err instanceof Error ? err.message : String(err)}`);
    await clearSession();
  }
}

// ---------------------------------------------------------------------
// expense-email-sync prompts (callback prefix "xs:<pending id>:<choice>")
// ---------------------------------------------------------------------
// The expense-email-sync function logs charges from bank alert emails and
// sends prompts here for anything that needed a guess or a decision; each
// prompt is a row in expense_sync_pending. Choices:
//   c<i>  change the logged entry's category to categories[i], then offer
//         to save a categoryRule for that merchant (ay = yes, an = no)
//   ok    the guessed category was right
//   o<i>  incoming PayNow offsets candidates[i]: add a negative cash entry
//   x     dismiss

// Read-modify-write guarded on updated_at (retries if the app or the sync
// function wrote in between), unlike setAppState's plain upsert.
async function mutateAppState(app: string, fn: (state: any) => any) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabase.from("app_state").select("state, updated_at").eq("user_id", USER_ID).eq("app", app).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error(`app_state "${app}" missing`);
    const next = fn(structuredClone(data.state));
    const { data: upd, error: updErr } = await supabase
      .from("app_state")
      .update({ state: next, updated_at: new Date().toISOString() })
      .eq("user_id", USER_ID)
      .eq("app", app)
      .eq("updated_at", data.updated_at)
      .select("app");
    if (updErr) throw updErr;
    if (upd && upd.length) return;
  }
  throw new Error(`app_state "${app}" kept changing; try again`);
}

async function handleExpenseSyncCallback(data: string) {
  const m = data.match(/^xs:(\d+):(\w+)$/);
  if (!m) return;
  const pid = parseInt(m[1], 10);
  const choice = m[2];
  const { data: row, error } = await supabase.from("expense_sync_pending").select("*").eq("id", pid).maybeSingle();
  if (error) throw error;
  if (!row) return;
  const p = row.payload ?? {};
  const resolve = (extra: Record<string, unknown> = {}) =>
    supabase.from("expense_sync_pending").update({ resolved_at: new Date().toISOString(), payload: { ...p, ...extra } }).eq("id", pid);

  if (choice === "ay" || choice === "an") {
    if (choice === "ay" && p.chosen && p.key) {
      await mutateAppState("expenses_automation", (s) => {
        s.categoryRules = s.categoryRules ?? [];
        if (!s.categoryRules.some((r: any) => r.merchantPattern.toLowerCase() === String(p.key).toLowerCase())) {
          s.categoryRules.push({ merchantPattern: p.key, category: p.chosen });
        }
        return s;
      });
      await sendMessage(`Saved — future "${p.key}" charges will be ${p.chosen}.`);
    } else {
      await sendMessage("OK, just this one.");
    }
    return;
  }
  if (row.resolved_at) {
    await sendMessage("Already handled.");
    return;
  }

  if (choice === "x") {
    await resolve();
    await sendMessage("Dismissed.");
  } else if (choice === "ok") {
    await resolve();
  } else if (row.kind === "category" && choice.startsWith("c")) {
    const category = p.categories?.[parseInt(choice.slice(1), 10)];
    if (!category) return;
    const app = p.target === "excluded" ? "expenses_automation" : "expenses";
    const key = p.target === "excluded" ? "excludedExpenses" : "expenses";
    let found = false;
    await mutateAppState(app, (s) => {
      for (const e of s[key] ?? []) if (e.id === p.entryId) { e.category = category; found = true; }
      return s;
    });
    await resolve({ chosen: category });
    if (!found) {
      await sendMessage("That entry isn't there any more (deleted in the app?).");
      return;
    }
    await sendMessage(`Changed to ${category}. Always use ${category} for "${p.key}"?`, [
      [{ text: "Yes, always", data: `xs:${pid}:ay` }, { text: "Just this once", data: `xs:${pid}:an` }],
    ]);
  } else if (row.kind === "incoming" && choice.startsWith("o")) {
    const cand = p.candidates?.[parseInt(choice.slice(1), 10)];
    if (!cand) return;
    const id = `offset-${row.message_id}`;
    await mutateAppState("expenses", (s) => {
      s.expenses = s.expenses ?? [];
      if (!s.expenses.some((e: any) => e.id === id)) {
        s.expenses.push({ id, date: p.date, amount: -p.amount, category: cand.category, cardId: "cash", note: `Offset: PayNow received for ${cand.note}` });
      }
      return s;
    });
    await resolve({ offsetOf: cand.id });
    await sendMessage(`Logged −$${Number(p.amount).toFixed(2)} (${cand.category}) offsetting ${cand.note}.`);
  }
}

async function handleCallback(cq: any) {
  if (!cq.message || String(cq.message.chat.id) !== CHAT_ID) {
    await answerCallback(cq.id);
    return;
  }
  const data: string = cq.data || "";
  try {
    if (data.startsWith("xs:")) {
      await handleExpenseSyncCallback(data);
      return;
    }
    const session = await getSession();

    if (data === "exp:restart") {
      await startExpenseFlow();
    } else if (data.startsWith("exp:cat:")) {
      const idx = parseInt(data.slice("exp:cat:".length), 10);
      const category = session.data.categories?.[idx];
      if (category != null) await promptExpensePayment(session.data.amount, category, session.data.note ?? "");
    } else if (data.startsWith("exp:pay:")) {
      const idx = parseInt(data.slice("exp:pay:".length), 10);
      const payment = session.data.payments?.[idx];
      if (payment) await finishExpense(session.data.amount, session.data.category, payment.id, payment.label, session.data.note ?? "");
    } else if (data === "set:adhoc_start") {
      await setSession("set", "awaiting_adhoc_name", {});
      await sendMessage("What exercise?");
    } else if (data.startsWith("set:ex:")) {
      const idx = parseInt(data.slice("set:ex:".length), 10);
      const ex = session.data.exercises?.[idx];
      if (ex) await promptSetPicker(session.data.templateIdx, session.data.focus, session.data.exercises, ex.exIdx);
    } else if (data.startsWith("set:setnum:")) {
      const setNumber = parseInt(data.slice("set:setnum:".length), 10);
      await promptWeightReps(session.data.templateIdx, session.data.focus, session.data.exercises, session.data.exIdx, setNumber);
    } else if (data === "set:wr:planned") {
      const ex = session.data.exercises.find((e: any) => e.exIdx === session.data.exIdx);
      await promptRpe(session.data, String(ex.weight ?? ""), String(ex.reps ?? ""));
    } else if (data === "set:wr:last") {
      const ex = session.data.exercises.find((e: any) => e.exIdx === session.data.exIdx);
      const trainingState = (await getAppState("training")) ?? { ...DEFAULT_TRAINING_STATE };
      const last = findLastLogged(trainingState, ex.name, session.data.setNumber);
      if (last) await promptRpe(session.data, String(last.weight), String(last.reps));
    } else if (data === "set:rpe_skip") {
      const { weight, reps } = session.data;
      await finishSet(session.data, weight, reps, "");
    } else if (data === "set:cont_same") {
      await promptSetPicker(session.data.templateIdx, session.data.focus, session.data.exercises, session.data.exIdx);
    } else if (data === "set:cont_new") {
      await promptExercisePicker(session.data.templateIdx, session.data.focus, session.data.exercises);
    } else if (data === "set:cont_done") {
      await clearSession();
      await sendMessage("Nice work.");
    } else if (data === "set:adhoc_rpe_skip") {
      const { exerciseName, weight, reps } = session.data;
      await finishAdhocSet(exerciseName, weight, reps, "");
    }
  } catch (err) {
    console.error(err);
    await sendMessage(`Something went wrong: ${err instanceof Error ? err.message : String(err)}`);
    await clearSession();
  } finally {
    await answerCallback(cq.id);
  }
}

// ---------------------------------------------------------------------
// Polling loop
// ---------------------------------------------------------------------

const POLL_LOCK_STALE_MS = 20 * 1000;

async function getOffset(): Promise<number> {
  const { data } = await supabase.from("telegram_poll_state").select("last_update_id").eq("id", 1).maybeSingle();
  return data?.last_update_id ?? 0;
}

async function setOffset(id: number) {
  await supabase.from("telegram_poll_state").upsert({ id: 1, last_update_id: id, updated_at: new Date().toISOString() });
}

// Claims the single poll lock via a conditional UPDATE (atomic at the row
// level: two concurrent calls can't both see locked_at as free), so
// overlapping cron-triggered invocations don't process the same Telegram
// update twice. Returns false if another invocation currently holds it.
async function acquirePollLock(): Promise<boolean> {
  const staleCutoff = new Date(Date.now() - POLL_LOCK_STALE_MS).toISOString();
  const { data } = await supabase
    .from("telegram_poll_state")
    .update({ locked_at: new Date().toISOString() })
    .eq("id", 1)
    .or(`locked_at.is.null,locked_at.lt.${staleCutoff}`)
    .select("id");
  return (data?.length ?? 0) > 0;
}

async function releasePollLock() {
  await supabase.from("telegram_poll_state").update({ locked_at: null }).eq("id", 1);
}

async function pollOnce(): Promise<number> {
  if (!(await acquirePollLock())) return 0;

  try {
    const offset = await getOffset();
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?offset=${offset + 1}&timeout=0`);
    const data = await res.json();
    if (!data.ok) {
      console.error("getUpdates failed", data);
      return 0;
    }

    const updates = data.result as any[];
    for (const update of updates) {
      if (update.callback_query) {
        if (typeof update.callback_query.data === "string" && update.callback_query.data.startsWith("out:")) {
          await handleOutreachCallback(update.callback_query);
        } else {
          await handleCallback(update.callback_query);
        }
      } else if (update.message) {
        // Job-keyword scanning runs on every message (group chats this bot
        // is in), independent of handleMessage's command handling, which
        // only ever acts on your own DM with the bot.
        await captureGroupPost(update.message);
        await checkJobKeywords(update.message);
        await handleMessage(update.message);
      } else if (update.channel_post) {
        await captureGroupPost(update.channel_post);
        await checkJobKeywords(update.channel_post);
      }
    }

    if (updates.length > 0) {
      const maxId = Math.max(...updates.map((u: any) => u.update_id));
      await setOffset(maxId);
    }
    return updates.length;
  } finally {
    await releasePollLock();
  }
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== CALL_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }

  const count = await pollOnce();
  return new Response(`processed ${count}`);
});
