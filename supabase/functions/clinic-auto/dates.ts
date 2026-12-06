// Dates named in an email the owner sent to Parkway, and whether the email is
// about being away. Pure functions. Only dates and one yes/no leave this
// module; the text is never stored or logged.

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const CONNECT = "(?:-|\\u2013|\\u2014|to|until|till|through|thru)";
const WD = "(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?,?\\s+)?";

export type Range = { from: string; to: string };
type Tok = { start: number; end: number; from: string; to: string; single: boolean };

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function valid(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Month and day without a year: the next occurrence, allowing up to 60 days
// back from the day the email was sent.
function infer(day: number, month: number, year: number | undefined, sent: Date): string | null {
  const y0 = year ?? sent.getUTCFullYear();
  if (!valid(y0, month, day)) return null;
  let out = isoOf(y0, month, day);
  if (year === undefined) {
    const floor = new Date(sent.getTime() - 60 * 86400000).toISOString().slice(0, 10);
    if (out < floor) {
      if (!valid(y0 + 1, month, day)) return null;
      out = isoOf(y0 + 1, month, day);
    }
  }
  return out;
}

function monthNo(s: string): number {
  return MONTHS[s.slice(0, 3).toLowerCase()];
}

export function extractRanges(text: string, sent: Date): Range[] {
  const toks: Tok[] = [];
  const yr = (s?: string) => (s ? Number(s) : undefined);
  const add = (m: RegExpExecArray, from: string | null, to: string | null, single: boolean) => {
    if (from && to && to >= from) toks.push({ start: m.index, end: m.index + m[0].length, from, to, single });
  };
  let m: RegExpExecArray | null;

  const same = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s*${CONNECT}\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+(\\d{4}))?`, "gi");
  while ((m = same.exec(text))) add(m, infer(Number(m[1]), monthNo(m[3]), yr(m[4]), sent), infer(Number(m[2]), monthNo(m[3]), yr(m[4]), sent), false);

  const dm = new RegExp(`${WD}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+(\\d{4}))?`, "gi");
  while ((m = dm.exec(text))) { const d = infer(Number(m[1]), monthNo(m[2]), yr(m[3]), sent); add(m, d, d, true); }

  const md = new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s+(\\d{4}))?`, "gi");
  while ((m = md.exec(text))) { const d = infer(Number(m[2]), monthNo(m[1]), yr(m[3]), sent); add(m, d, d, true); }

  // Day-first numeric dates (Singapore): 26/2, 26/02/27, 26/2/2027.
  const num = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d/])/g;
  while ((m = num.exec(text))) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : undefined;
    const d = infer(Number(m[1]), Number(m[2]), y, sent);
    add(m, d, d, true);
  }

  // Keep the widest token where two overlap, then order by position.
  toks.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Tok[] = [];
  for (const t of toks) {
    const last = kept[kept.length - 1];
    if (last && t.start < last.end) continue;
    kept.push(t);
  }

  // "26 Feb - 4 Mar": two single dates joined by a connector are one range.
  const joiner = new RegExp(`^\\s*${CONNECT}\\s*$`, "i");
  const out: Range[] = [];
  for (let i = 0; i < kept.length; i++) {
    const a = kept[i];
    const b = kept[i + 1];
    if (a.single && b && b.single && joiner.test(text.slice(a.end, b.start)) && b.from >= a.from) {
      out.push({ from: a.from, to: b.to });
      i++;
    } else out.push({ from: a.from, to: a.to });
  }
  // A range over 90 days is not an absence notice; drop it.
  return out.filter((r) => (Date.parse(r.to) - Date.parse(r.from)) / 86400000 <= 90);
}

// The email is about being away or changing cover, not (say) a contract.
const INTENT = /\b(leave|away|unavailable|not available|overseas|abroad|travel(?:l?ing)?|trip|holiday|vacation|out of (?:the )?(?:country|town|office)|(?:won'?t|will not|cannot|can'?t) be (?:able|available|around|in)|unable|not able|off|swap|reschedul\w*|cancel\w*|release)\b/i;

export function hasAbsenceIntent(text: string): boolean {
  return INTENT.test(text);
}

// Drops quoted earlier mail so only what the owner wrote is read.
export function ownText(text: string): string {
  let t = String(text || "").replace(/\r/g, "");
  const cut = [/^\s*On .{5,200}wrote:\s*$/im, /^\s*-{2,}\s*Original Message/im, /^\s*From:\s.+\n\s*(?:Sent|Date):/im].map((r) => r.exec(t)?.index).filter((i): i is number => i !== undefined);
  if (cut.length) t = t.slice(0, Math.min(...cut));
  return t.split("\n").filter((l) => !/^\s*>/.test(l)).join("\n");
}
