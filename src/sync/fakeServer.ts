// Test double of the sync API, shared by the sync and scheduler tests.
import { ApiError, type PullResult, type PushResult, type SyncApi, type WireItem } from './api';

/** In-memory version of backend/src/Sync.php (same epoch / seq rules). */
export class FakeServer {
  users = new Map<number, { seq: number; epoch: number; items: Map<string, WireItem & { seq: number }> }>();
  pullLimit = 500;
  pushes = 0;
  /** what the server refuses to store */
  refuse: (i: WireItem) => boolean = () => false;
  user(id: number) {
    if (!this.users.has(id)) this.users.set(id, { seq: 0, epoch: 1, items: new Map() });
    return this.users.get(id)!;
  }
  api(userId: number): SyncApi {
    return {
      pull: async (since, epoch, limit = 1000): Promise<PullResult> => {
        limit = Math.min(limit, this.pullLimit);
        const u = this.user(userId);
        const reset = epoch !== u.epoch;
        const from = reset ? 0 : since;
        const rows = [...u.items.values()]
          .filter((i) => i.seq > from)
          .sort((a, b) => a.seq - b.seq)
          .slice(0, limit);
        return {
          items: rows.map(({ seq: _s, ...i }) => i),
          cursor: rows.length ? rows[rows.length - 1].seq : from,
          more: rows.length === limit,
          epoch: u.epoch,
          head: u.seq,
          reset,
        };
      },
      push: async (epoch, items): Promise<PushResult> => {
        const u = this.user(userId);
        if (epoch !== u.epoch) throw new ApiError(409, 'epoch_changed', 'reset');
        this.pushes++;
        if (items.some(this.refuse))
          throw new ApiError(413, 'item_too_large', 'Item 0 is larger than the server allows.');
        for (const it of items) {
          u.seq++;
          u.items.set(`${it.kind}:${it.key}`, { ...it, data: it.deleted ? null : it.data, seq: u.seq });
        }
        return { cursor: u.seq, epoch: u.epoch };
      },
    };
  }
  wipe(userId: number) {
    const u = this.user(userId);
    u.items.clear();
    u.epoch++;
    u.seq = 0;
  }
  live(userId: number, kind: string) {
    return [...this.user(userId).items.values()].filter((i) => i.kind === kind && !i.deleted);
  }
}
