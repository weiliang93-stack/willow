// Household net worth from TeoLoh Financial Planning > Balances.
//
// The tab has three stacked blocks, each under its own "Updated On" row of
// date serials (one column per month): WEI LIANG, ZHEN LING and
// JOINT ACCOUNT, each ending in a "Total" row, then an "Overall Total" row.
// Rows and columns are found by label and date, never by a fixed cell.
//
// The chosen month is the latest column where:
//   - all three "Updated On" rows carry the same date serial,
//   - every block's Total is a number other than 0 (a pre-created future
//     column whose SUM is still 0 is skipped),
//   - Wei Liang's five inputs (Savings, Investments, CPF OA/SA/MA) are filled,
//   - Overall Total is a number and equals the three totals within $1.
// If no column passes, parseNetWorth throws and the caller writes nothing,
// so the hub keeps its previous figures. Amounts are rounded to cents.

export type NetWorthPerson = { name: string; amount: number };
// Earmarked joint funds, read label-driven from the JOINT ACCOUNT block
// of the same Balances column as the net-worth total. bucketList comes
// from the Household Ledger workbook (see index.ts); parseNetWorth
// leaves it null and the caller fills or preserves it.
export type EarmarkedFunds = {
  childInvestment: number | null;
  pregnancyFund: number | null;
  stupidFund: number | null;
  travel: number | null;
  miscFund: number | null;
  jointTotal: number | null;
  bucketList: number | null;
};
export type NetWorthSnapshot = {
  asOf: string;
  total: number;
  byPerson: NetWorthPerson[];
  earmarked: EarmarkedFunds;
  // Change in Overall Total vs the previous complete month column;
  // vsMonth is that column's date (YYYY-MM-DD). Null when there is no
  // earlier complete column.
  movement: { amount: number; vsMonth: string } | null;
  sourceUrl: string;
  syncedAt: string;
};

const EARMARKED_LABELS: [keyof EarmarkedFunds, string[]][] = [
  ["childInvestment", ["child investment"]],
  ["pregnancyFund", ["pregnancy", "pregnancy fund"]],
  ["stupidFund", ["stupid", "stupid fund"]],
  ["travel", ["travel", "travel fund"]],
  ["miscFund", ["misc", "misc fund"]],
];

type Grid = unknown[][];

const BLOCKS: { label: string; name: string }[] = [
  { label: "wei liang", name: "Wei Liang" },
  { label: "zhen ling", name: "Zhen Ling" },
  { label: "joint account", name: "Joint" },
];
const WL_INPUTS = ["savings", "investments", "cpf oa", "cpf sa", "cpf ma"];

function norm(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase().replace(/:$/, "");
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[$,\s]/g, "");
    if (cleaned !== "" && /^-?\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
  }
  return null;
}

function cell(grid: Grid, r: number, c: number): unknown {
  const row = grid[r];
  return row && c >= 0 ? row[c] : undefined;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function serialToISO(n: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
}

type Block = { name: string; header: number; total: number; rows: Record<string, number> };

function findBlock(grid: Grid, label: string, name: string): Block {
  const start = grid.findIndex((row) => norm((row || [])[0]) === label);
  if (start < 0) throw new Error(`no "${label.toUpperCase()}" block on the Balances tab`);
  const rows: Record<string, number> = {};
  let total = -1;
  for (let r = start; r < grid.length && r < start + 25; r++) {
    if (r > start && norm(cell(grid, r, 0)) !== "") break;
    const key = norm(cell(grid, r, 1));
    if (key === "total") {
      total = r;
      break;
    }
    if (key && !(key in rows)) rows[key] = r;
  }
  if (total < 0) throw new Error(`no Total row in the ${label.toUpperCase()} block`);
  let header = -1;
  for (let r = start - 1; r >= 0; r--) {
    if (norm(cell(grid, r, 1)) === "updated on") {
      header = r;
      break;
    }
  }
  if (header < 0) throw new Error(`no "Updated On" row above the ${label.toUpperCase()} block`);
  return { name, header, total, rows };
}

export function parseNetWorth(grid: Grid, sourceUrl: string, syncedAt: string): NetWorthSnapshot {
  const blocks = BLOCKS.map((b) => findBlock(grid, b.label, b.name));
  const wl = blocks[0];
  const missing = WL_INPUTS.filter((k) => !(k in wl.rows));
  if (missing.length) throw new Error(`WEI LIANG block is missing rows: ${missing.join(", ")}`);
  const overallRow = grid.findIndex((row) => norm((row || [])[0]) === "overall total");
  if (overallRow < 0) throw new Error('no "Overall Total" row on the Balances tab');

  const width = Math.max(0, ...grid.map((row) => (row || []).length));
  const complete: { col: number; date: number }[] = [];
  let best: { col: number; date: number } | null = null;
  for (let c = 2; c < width; c++) {
    const date = num(cell(grid, wl.header, c));
    if (date == null || date < 40000) continue;
    if (!blocks.every((b) => num(cell(grid, b.header, c)) === date)) continue;
    const totals = blocks.map((b) => num(cell(grid, b.total, c)));
    if (totals.some((t) => t == null || t === 0)) continue;
    if (!WL_INPUTS.every((k) => num(cell(grid, wl.rows[k], c)) != null)) continue;
    const overall = num(cell(grid, overallRow, c));
    if (overall == null) continue;
    const sum = (totals as number[]).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - overall) > 1) continue;
    complete.push({ col: c, date });
    if (!best || date > best.date) best = { col: c, date };
  }
  if (!best) throw new Error("no complete month column on the Balances tab");

  const byPerson = blocks.map((b) => ({ name: b.name, amount: round2(num(cell(grid, b.total, best!.col)) as number) }));
  const total = round2(num(cell(grid, overallRow, best.col)) as number);
  const previous = complete.filter((c) => c.date < best!.date).sort((a, b) => b.date - a.date)[0];
  const movement = previous
    ? {
      amount: round2(total - (num(cell(grid, overallRow, previous.col)) as number)),
      vsMonth: serialToISO(previous.date),
    }
    : null;
  const joint = blocks[2];
  const earmarked = {
    childInvestment: null,
    pregnancyFund: null,
    stupidFund: null,
    travel: null,
    miscFund: null,
    jointTotal: round2(num(cell(grid, joint.total, best.col)) as number),
    bucketList: null,
  } as EarmarkedFunds;
  for (const [key, labels] of EARMARKED_LABELS) {
    const row = labels.map((label) => joint.rows[label]).find((r) => r !== undefined);
    if (row !== undefined) {
      const value = num(cell(grid, row, best.col));
      earmarked[key] = value === null ? null : round2(value);
    }
  }
  return {
    asOf: serialToISO(best.date),
    total,
    byPerson,
    earmarked,
    movement,
    sourceUrl,
    syncedAt,
  };
}
