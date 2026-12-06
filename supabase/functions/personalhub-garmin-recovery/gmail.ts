// Read-only Gmail client for the owner's personal inbox (OAuth refresh
// token; the same GMAIL_* secrets the expense-email-sync function uses).
// This function only lists and reads messages: it never labels, archives,
// trashes or sends. Trash is included because the weekly Garmin emails
// are trashed after they're read.

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GmailReader {
  private token: string | null = null;
  constructor(private clientId: string, private clientSecret: string, private refreshToken: string) {}

  private async accessToken(): Promise<string> {
    if (this.token) return this.token;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, refresh_token: this.refreshToken, grant_type: "refresh_token" }),
    });
    // Status only: the response body can echo client details.
    if (!res.ok) throw new Error(`Gmail token refresh failed: ${res.status}`);
    this.token = (await res.json()).access_token;
    return this.token!;
  }

  private async call(path: string): Promise<any> {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await this.accessToken()}` } });
    if (!res.ok) throw new Error(`Gmail GET ${path.split("?")[0]} failed: ${res.status}`);
    return res.json();
  }

  async listIds(q: string, max = 20): Promise<string[]> {
    const params = new URLSearchParams({ q, includeSpamTrash: "true", maxResults: String(max) });
    const data = await this.call(`/messages?${params}`);
    return (data.messages ?? []).map((m: { id: string }) => m.id);
  }

  async get(id: string): Promise<{ subject: string; internalDate: number; text: string }> {
    const m = await this.call(`/messages/${id}?format=full`);
    let subject = "";
    for (const h of m.payload?.headers ?? []) if (String(h.name).toLowerCase() === "subject") subject = h.value;
    const plain: string[] = [];
    const html: string[] = [];
    const walk = (part: any) => {
      if (!part) return;
      const data = part.body?.data;
      if (data && part.mimeType === "text/plain") plain.push(decode(data));
      else if (data && part.mimeType === "text/html") html.push(decode(data));
      for (const p of part.parts ?? []) walk(p);
    };
    walk(m.payload);
    const text = plain.length ? plain.join("\n") : html.join("\n").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
    return { subject, internalDate: Number(m.internalDate), text };
  }
}

function decode(b64url: string): string {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
