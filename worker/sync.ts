/**
 * Storage behind device sync. One Durable Object with its own SQLite database
 * holds the latest version of every row. Each accepted change gets the next
 * revision number, so a device asks only for what is newer than it has seen.
 */
interface Sql { exec(query: string, ...values: unknown[]): { toArray(): Record<string, any>[] } }
interface ObjectState { storage: { sql: Sql; transactionSync<T>(f: () => T): T } }

export interface Change { k: string; base: number; body: string | null }
export interface SyncRequest { epoch: string; since: number; changes: Change[] }

/** A reply stops growing at this many characters; the device then asks for the next page. */
const PAGE = 1_500_000;
/** A SQLite row may hold 2 MB. Arabic text takes two bytes per character. */
const MAX_ROW = 900_000;
const MAX_PART = 1_600_000;

export class SyncStore {
  private sql: Sql;
  private epoch: string;
  constructor(private state: ObjectState) {
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rows (k TEXT PRIMARY KEY, rev INTEGER NOT NULL, body TEXT)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS by_rev ON rows (rev)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS files (id TEXT, i INTEGER, n INTEGER, data BLOB, PRIMARY KEY (id, i))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS info (k TEXT PRIMARY KEY, v TEXT)');
    // Names this database, so a device notices when it was emptied or replaced.
    this.sql.exec("INSERT OR IGNORE INTO info VALUES ('epoch', ?)", crypto.randomUUID());
    this.epoch = this.sql.exec("SELECT v FROM info WHERE k = 'epoch'").toArray()[0].v;
  }

  async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const at = `${request.method} ${pathname}`;
    if (at === 'POST /api/sync') return Response.json(this.sync(await request.json() as SyncRequest));
    if (at === 'POST /api/sync/lock') return Response.json(this.lock(await request.json() as { holder: string; ttl: number }));
    const id = searchParams.get('id') ?? '';
    const i = Number(searchParams.get('i'));
    if (at === 'PUT /api/sync/file' && id) {
      const data = await request.arrayBuffer();
      if (data.byteLength > MAX_PART) return new Response(null, { status: 413 });
      this.sql.exec('INSERT OR REPLACE INTO files VALUES (?, ?, ?, ?)', id, i, Number(searchParams.get('n')), data);
      return Response.json({ ok: true });
    }
    if (at === 'GET /api/sync/file' && id) {
      const [part] = this.sql.exec('SELECT n, data FROM files WHERE id = ? AND i = ?', id, i).toArray();
      if (!part) return new Response(null, { status: 404 });
      return new Response(part.data, { headers: { 'content-type': 'application/octet-stream', 'x-parts': String(part.n), 'cache-control': 'no-store' } });
    }
    return new Response(null, { status: 404 });
  }

  private sync({ epoch, since, changes }: SyncRequest) {
    if (epoch && epoch !== this.epoch) return { epoch: this.epoch, reset: true, accepted: {}, rows: [], rev: 0, more: false };
    const accepted: Record<string, number> = {};
    const tooLarge: string[] = [];
    this.state.storage.transactionSync(() => {
      let rev: number = this.sql.exec('SELECT COALESCE(MAX(rev), 0) AS rev FROM rows').toArray()[0].rev;
      for (const c of changes) {
        if ((c.body?.length ?? 0) > MAX_ROW) { tooLarge.push(c.k); continue; }
        const [now] = this.sql.exec('SELECT rev, body FROM rows WHERE k = ?', c.k).toArray();
        // The same content again: a repeated request whose reply was lost, or two devices that agree.
        if (now && now.body === c.body) { accepted[c.k] = now.rev; continue; }
        if (!now && c.body === null) { accepted[c.k] = 0; continue; }
        // Another device changed it first. It is in the rows below, and the device merges.
        if ((now?.rev ?? 0) !== c.base) continue;
        this.sql.exec('INSERT OR REPLACE INTO rows VALUES (?, ?, ?)', c.k, ++rev, c.body);
        accepted[c.k] = rev;
        if (c.body === null && c.k.startsWith('files/')) this.sql.exec('DELETE FROM files WHERE id = ?', c.k.slice(6));
      }
    });
    const rows: { k: string; rev: number; body: string | null }[] = [];
    let size = 0;
    let rev = since;
    let more = false;
    for (;;) {
      const page = this.sql.exec('SELECT k, rev, body FROM rows WHERE rev > ? ORDER BY rev LIMIT 50', rev).toArray();
      for (const r of page) {
        if (size > PAGE) { more = true; break; }
        rev = r.rev;
        if (accepted[r.k] === r.rev) continue; // the device has it already
        rows.push(r as (typeof rows)[number]);
        size += r.body?.length ?? 0;
      }
      if (more || page.length < 50) break;
    }
    return { epoch: this.epoch, accepted, tooLarge, rows, rev, more };
  }

  /** One device at a time asks the AI. `fresh` means another device had the turn before. */
  private lock({ holder, ttl }: { holder: string; ttl: number }) {
    const [row] = this.sql.exec("SELECT v FROM info WHERE k = 'lock'").toArray();
    const now = Date.now();
    const held = row ? JSON.parse(row.v) as { holder: string; until: number } : null;
    if (held && held.holder !== holder && held.until > now) return { acquired: false };
    this.sql.exec("INSERT OR REPLACE INTO info VALUES ('lock', ?)", JSON.stringify({ holder, until: now + Math.min(ttl, 300_000) }));
    return { acquired: true, fresh: held?.holder !== holder };
  }
}
