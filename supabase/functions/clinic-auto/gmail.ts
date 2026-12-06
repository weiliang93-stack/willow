// Read-only Gmail client for the owner's personal inbox (OAuth refresh token;
// the same GMAIL_* secrets expense-email-sync and personalhub-garmin-recovery
// use). It lists messages, reads headers, and reads the TEXT of a message.
//
// Hard rules for this function:
//  - it never labels, archives, trashes or sends;
//  - it never fetches an attachment: parts that carry a filename or an
//    attachmentId are skipped, and the attachments endpoint is never called;
//  - errors carry a status code only (a response body can echo mail content).

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export type Meta = { id: string; from: string; to: string; cc: string; subject: string; internalDate: number };

type Part = { mimeType?: string; filename?: string; body?: { data?: string; attachmentId?: string }; parts?: Part[] };

// Text of a message payload: text/plain parts, else text/html with tags
// stripped. Attachment parts are skipped whatever their type.
export function extractText(payload: Part | undefined): string {
  const plain: string[] = [];
  const html: string[] = [];
  const walk = (part: Part | undefined) => {
    if (!part) return;
    const isAttachment = !!part.filename || !!part.body?.attachmentId;
    if (!isAttachment && part.body?.data) {
      if (part.mimeType === "text/plain") plain.push(decode(part.body.data));
      else if (part.mimeType === "text/html") html.push(decode(part.body.data));
    }
    for (const p of part.parts ?? []) walk(p);
  };
  walk(payload);
  if (plain.length) return plain.join("\n");
  return html
    .join("\n")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export class GmailReader {
  private token: string | null = null;
  private clientId: string;
  private clientSecret: string;
  private refreshToken: string;
  constructor(clientId: string, clientSecret: string, refreshToken: string) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.refreshToken = refreshToken;
  }

  private async accessToken(): Promise<string> {
    if (this.token) return this.token;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, refresh_token: this.refreshToken, grant_type: "refresh_token" }),
    });
    if (!res.ok) throw new Error(`Gmail token refresh failed: ${res.status}`);
    this.token = (await res.json()).access_token;
    return this.token!;
  }

  private async call(path: string): Promise<any> {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await this.accessToken()}` } });
    if (!res.ok) throw new Error(`Gmail GET ${path.split("?")[0].replace(/\/[0-9a-f]{10,}$/i, "/{id}")} failed: ${res.status}`);
    return res.json();
  }

  // True when the refresh token still works and the mailbox answers. No
  // address or content is returned.
  async ok(): Promise<boolean> {
    await this.call("/profile");
    return true;
  }

  async listIds(q: string, max = 100): Promise<string[]> {
    const params = new URLSearchParams({ q, includeSpamTrash: "true", maxResults: String(max) });
    const data = await this.call(`/messages?${params}`);
    return (data.messages ?? []).map((m: { id: string }) => m.id);
  }

  async meta(id: string): Promise<Meta> {
    const params = new URLSearchParams({ format: "metadata" });
    for (const h of ["From", "To", "Cc", "Subject"]) params.append("metadataHeaders", h);
    const m = await this.call(`/messages/${id}?${params}`);
    const h: Record<string, string> = {};
    for (const x of m.payload?.headers ?? []) h[String(x.name).toLowerCase()] = String(x.value);
    return { id, from: h["from"] ?? "", to: h["to"] ?? "", cc: h["cc"] ?? "", subject: h["subject"] ?? "", internalDate: Number(m.internalDate) };
  }

  async text(id: string): Promise<string> {
    const m = await this.call(`/messages/${id}?format=full`);
    return extractText(m.payload);
  }
}

function decode(b64url: string): string {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
