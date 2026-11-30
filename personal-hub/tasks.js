// Today's tasks card for the Week tab. All Google Tasks wording and markup
// lives here; script.js only calls the personalhub-tasks Edge Function and
// repaints. No network, no DOM. Titles come from the owner's own Google
// Tasks via that function and are always escaped here.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PersonalHubTasks = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function esc(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // Turn the function's reply into card state.
  function fromResponse(res) {
    if (!res || res.ok === false) return { status: "error", items: [], truncated: false, text: errorText(res && res.error) };
    const data = res.data || {};
    if (data.connected === false) return { status: "off", items: [], truncated: false, reason: data.reason === "auth_failed" ? "auth_failed" : "not_configured" };
    const items = (Array.isArray(data.tasks) ? data.tasks : [])
      .filter((t) => t && typeof t.id === "string" && typeof t.listId === "string")
      .map((t) => ({
        id: t.id,
        listId: t.listId,
        listTitle: String(t.listTitle || "Tasks"),
        title: String(t.title || "(untitled task)"),
        overdueDays: Number.isFinite(t.overdueDays) && t.overdueDays > 0 ? Math.floor(t.overdueDays) : 0,
        done: false,
      }));
    return { status: "ready", items, truncated: Boolean(data.truncated), today: /^\d{4}-\d{2}-\d{2}$/.test(String(data.today || "")) ? data.today : "" };
  }

  function errorText(message) {
    const text = String(message || "").trim();
    if (/not signed in|missing authorization|not authorized/i.test(text)) return "Sign in again to see tasks.";
    return "Couldn't load tasks. Try Refresh in a moment.";
  }

  function toggleError(message) {
    const text = String(message || "").trim();
    if (/needs_write_scope/i.test(text)) return "Google Tasks is connected read-only, so it can't be ticked off here yet.";
    if (/only tasks due today/i.test(text)) return "That task isn't due today any more. Refresh the list.";
    if (/not found/i.test(text)) return "That task is gone. Refresh the list.";
    if (/not signed in|missing authorization|not authorized/i.test(text)) return "Sign in again to tick tasks.";
    return "Couldn't update that task. It was put back; try again.";
  }

  // The user's own calendar date from the device clock, YYYY-MM-DD (not UTC,
  // not Singapore): he is in Japan some weeks. The function checks it.
  function localDay(date) {
    const d = date instanceof Date ? date : new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  const MAX_TITLE = 200;

  // Check the add form before calling the function. The function checks again.
  function checkNew(title, due) {
    const t = String(title || "").replace(/\s+/g, " ").trim();
    if (!t) return { ok: false, error: "Type a task first." };
    if (t.length > MAX_TITLE) return { ok: false, error: `Keep the title under ${MAX_TITLE + 1} characters.` };
    const d = String(due || "").trim();
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: "Pick a valid due date." };
    return { ok: true, title: t, due: d };
  }

  function addError(message) {
    const text = String(message || "").trim();
    if (/needs_write_scope/i.test(text)) return "Google Tasks is connected read-only, so tasks can't be added here yet.";
    if (/too many adds/i.test(text)) return "Too many tasks added just now. Wait a moment and try again.";
    if (/title too long/i.test(text)) return `Keep the title under ${MAX_TITLE + 1} characters.`;
    if (/title required/i.test(text)) return "Type a task first.";
    if (/bad due date/i.test(text)) return "Pick a valid due date.";
    if (/not signed in|missing authorization|not authorized/i.test(text)) return "Sign in again to add tasks.";
    return "Couldn't add that task. Your text is still here; try again.";
  }

  // The reply to a successful add, in words. `due` is the YYYY-MM-DD sent.
  function addedText(res, due, today) {
    const shown = res && res.data && typeof res.data.shown === "boolean" ? res.data.shown : !due || !today || due <= today;
    return shown ? "Task added." : `Task added for ${due}. It shows here when it's due.`;
  }

  function addForm(st) {
    const draft = st.draft || {};
    const busy = Boolean(st.adding);
    const due = draft.due !== undefined ? draft.due : st.today || "";
    return `<form class="card task-add" data-task-add autocomplete="off">
      <input type="text" name="title" maxlength="${MAX_TITLE}" placeholder="Add a task" aria-label="New task title" value="${esc(draft.title || "")}"${busy ? " disabled" : ""}>
      <input type="date" name="due" value="${esc(due)}" aria-label="Due date"${busy ? " disabled" : ""}>
      <button type="submit" class="text-btn"${busy ? " disabled" : ""}>${busy ? "Adding…" : "Add"}</button>
    </form>`;
  }

  function dueText(days) {
    if (days <= 0) return "Due today";
    return `Overdue by ${days} ${days === 1 ? "day" : "days"}`;
  }

  function row(item, busy) {
    const overdue = item.overdueDays > 0;
    const sub = `${dueText(item.overdueDays)} · ${item.listTitle}`;
    return `<label class="check-row task-row${item.done ? " is-done" : ""}${overdue ? " is-overdue" : ""}">
      <input type="checkbox" data-task="${esc(item.id)}" data-list="${esc(item.listId)}"${item.done ? " checked" : ""}${busy ? " disabled" : ""} aria-label="${esc(`Done: ${item.title}`)}">
      <span><b>${esc(item.title)}</b><small class="aside">${esc(sub)}</small></span>
      ${overdue && !item.done ? '<span class="pill bill task-flag">Overdue</span>' : ""}
    </label>`;
  }

  // t = { status, items, busy, msg, truncated, reason, text, today, adding, draft }
  function cardHtml(t) {
    const st = t || { status: "loading", items: [] };
    const items = Array.isArray(st.items) ? st.items : [];
    const open = items.filter((i) => !i.done).length;
    const aside = st.status === "ready" ? `<span class="aside">${open} open</span>` : "";
    const refresh = st.status === "ready" || st.status === "error" ? '<button type="button" class="text-btn" data-action="tasks-refresh">Refresh</button>' : "";
    const head = `<div class="section-head"><h2>Today's tasks</h2><div class="section-actions">${aside}${refresh}</div></div>`;
    let body;
    if (st.status === "loading") body = '<div class="card empty-card">Loading tasks…</div>';
    else if (st.status === "signed-out") body = '<div class="card empty-card">Sign in to see tasks.</div>';
    else if (st.status === "off")
      body = `<div class="card empty-card">${st.reason === "auth_failed" ? "Google Tasks access needs to be renewed." : "Google Tasks isn't connected yet."} It switches on once the Google Tasks permission is added to the Supabase secrets.</div>`;
    else if (st.status === "error") body = `<div class="card empty-card">${esc(st.text || "Couldn't load tasks.")}</div>`;
    else if (!items.length) body = '<div class="card empty-card">Nothing due today.</div>';
    else body = `<div class="card list-card">${items.map((i) => row(i, Boolean(st.busy && st.busy[i.id]))).join("")}</div>`;
    const form = st.status === "ready" ? addForm(st) : "";
    const more = st.status === "ready" && st.truncated ? '<p class="footnote">Showing the first 60. Tick some off in Google Tasks to see the rest.</p>' : "";
    const msg = st.msg ? `<p class="footnote task-msg" role="status" aria-live="polite">${esc(st.msg)}</p>` : "";
    return `${head}${body}${form}${more}${msg}`;
  }

  return { fromResponse, errorText, toggleError, localDay, checkNew, addError, addedText, dueText, cardHtml, MAX_TITLE };
});
