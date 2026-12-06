import assert from "node:assert/strict";
import test from "node:test";
import { extractText } from "./gmail.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64url");

test("text parts are read, attachment parts are skipped whatever their type", () => {
  const payload = {
    mimeType: "multipart/mixed",
    parts: [
      { mimeType: "text/plain", body: { data: b64("hello plain") } },
      { mimeType: "text/plain", filename: "notes.txt", body: { data: b64("ATTACHED TEXT") } },
      { mimeType: "application/octet-stream", filename: "Appointment Event 123456.ics", body: { attachmentId: "abc" } },
      { mimeType: "text/html", body: { attachmentId: "def", data: b64("<p>INLINE ATTACHMENT</p>") } },
    ],
  };
  const t = extractText(payload);
  assert.equal(t, "hello plain");
});

test("html is used only when there is no plain part, with tags stripped", () => {
  const t = extractText({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: { data: b64("<style>x{}</style><div>Visit</div><p>12/6/26&nbsp;2:00 PM</p>") } }] });
  assert.match(t, /Visit/);
  assert.match(t, /12\/6\/26 2:00 PM/);
  assert.doesNotMatch(t, /<|x\{\}/);
  assert.equal(extractText(undefined), "");
});
