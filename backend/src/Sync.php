<?php
declare(strict_types=1);

/**
 * Stores and returns the user's synced items. The app decides what an item is; the server only keeps the
 * latest version of each (kind, key) and numbers every change with the user's `seq`, so a device can ask
 * for "everything since change N".
 */
final class Sync
{
    public const KINDS = ['game', 'review', 'annotation', 'setting', 'puzzleAttempt', 'puzzleRun', 'openingDrill'];
    private const PULL_BYTES = 4 * 1024 * 1024;

    public static function pull(array $user): array
    {
        $since = max(0, (int) ($_GET['since'] ?? 0));
        $limit = min(1000, max(1, (int) ($_GET['limit'] ?? 500)));
        $state = Db::one('SELECT seq, epoch FROM users WHERE id = ?', [$user['id']]);
        $epoch = (int) $state['epoch'];
        $head = (int) $state['seq'];
        $clientEpoch = (int) ($_GET['epoch'] ?? 0);
        // a different epoch means the cloud copy was wiped (or this is a first sync): the client starts over
        if ($clientEpoch !== $epoch) $since = 0;

        $rows = Db::all('SELECT kind, item_key, stamp, deleted, seq, data FROM items WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ' . $limit,
            [$user['id'], $since]);
        $items = [];
        $bytes = 0;
        $cursor = $since;
        $cut = false;
        foreach ($rows as $r) {
            $size = $r['data'] === null ? 0 : strlen($r['data']);
            if ($items && $bytes + $size > self::PULL_BYTES) { $cut = true; break; }
            $bytes += $size;
            $items[] = [
                'kind' => $r['kind'],
                'key' => $r['item_key'],
                'stamp' => $r['stamp'],
                'deleted' => (bool) $r['deleted'],
                'data' => $r['data'] === null ? null : base64_encode($r['data']),
            ];
            $cursor = (int) $r['seq'];
        }
        return [
            'items' => $items,
            'cursor' => $cursor,
            'more' => $cut || count($rows) === $limit,
            'epoch' => $epoch,
            'head' => $head,
            'reset' => $clientEpoch !== $epoch,
        ];
    }

    public static function push(array $user, array $body): array
    {
        $items = $body['items'] ?? null;
        $epoch = (int) ($body['epoch'] ?? 0);
        if (!is_array($items) || !array_is_list($items)) throw new ApiError(400, 'bad_request', '"items" must be a list.');
        $max = (int) cfg('limits.max_items_per_push', 1000);
        if (count($items) > $max) throw new ApiError(413, 'too_many_items', "Send at most $max items per request.");
        $maxItem = (int) cfg('limits.max_item_bytes', 2 * 1024 * 1024);

        $clean = [];
        foreach ($items as $i => $it) {
            if (!is_array($it)) throw new ApiError(400, 'bad_item', "Item $i is not an object.");
            $kind = (string) ($it['kind'] ?? '');
            $key = (string) ($it['key'] ?? '');
            $stamp = (string) ($it['stamp'] ?? '');
            $deleted = (bool) ($it['deleted'] ?? false);
            if (!in_array($kind, self::KINDS, true)) throw new ApiError(400, 'bad_item', "Item $i has an unknown kind.");
            if ($key === '' || strlen($key) > 190) throw new ApiError(400, 'bad_item', "Item $i has an invalid key.");
            if ($stamp === '' || strlen($stamp) > 64) throw new ApiError(400, 'bad_item', "Item $i has an invalid stamp.");
            $data = null;
            if (!$deleted) {
                $data = base64_decode((string) ($it['data'] ?? ''), true);
                if ($data === false || $data === '') throw new ApiError(400, 'bad_item', "Item $i has no data.");
                if (strlen($data) > $maxItem) throw new ApiError(413, 'item_too_large', "Item $i ($kind) is larger than the server allows.");
            }
            $clean["$kind\0$key"] = ['kind' => $kind, 'key' => $key, 'stamp' => $stamp, 'deleted' => $deleted, 'data' => $data];
        }
        $clean = array_values($clean);

        return Db::tx(static function () use ($user, $clean, $epoch): array {
            // locks the user row, so pushes from two devices are applied one after the other
            $state = Db::one('SELECT seq, epoch FROM users WHERE id = ? FOR UPDATE', [$user['id']]);
            if ((int) $state['epoch'] !== $epoch) {
                throw new ApiError(409, 'epoch_changed', 'The cloud copy was reset. Sync again.');
            }
            if (!$clean) return ['cursor' => (int) $state['seq'], 'epoch' => (int) $state['epoch']];

            // quota: current usage, minus what these items replace, plus what they add
            $usage = (int) Db::value('SELECT COALESCE(SUM(size), 0) FROM items WHERE user_id = ?', [$user['id']]);
            $replaced = 0;
            foreach (array_chunk($clean, 200) as $chunk) {
                $where = implode(' OR ', array_fill(0, count($chunk), '(kind = ? AND item_key = ?)'));
                $params = [$user['id']];
                foreach ($chunk as $c) { $params[] = $c['kind']; $params[] = $c['key']; }
                $replaced += (int) Db::value("SELECT COALESCE(SUM(size), 0) FROM items WHERE user_id = ? AND ($where)", $params);
            }
            $added = array_sum(array_map(static fn ($c) => $c['data'] === null ? 0 : strlen($c['data']), $clean));
            $quota = (int) cfg('limits.quota_bytes', 1000 * 1024 * 1024);
            if ($added > $replaced && $usage - $replaced + $added > $quota) {
                throw new ApiError(413, 'quota_exceeded', 'Your cloud storage is full.');
            }

            $seq = (int) $state['seq'];
            $now = now_utc();
            $stmt = Db::pdo()->prepare(
                'INSERT INTO items (user_id, kind, item_key, stamp, deleted, seq, size, data, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE stamp = VALUES(stamp), deleted = VALUES(deleted), seq = VALUES(seq),
                                         size = VALUES(size), data = VALUES(data), updated_at = VALUES(updated_at)'
            );
            foreach ($clean as $c) {
                $seq++;
                $stmt->bindValue(1, $user['id'], PDO::PARAM_INT);
                $stmt->bindValue(2, $c['kind']);
                $stmt->bindValue(3, $c['key']);
                $stmt->bindValue(4, $c['stamp']);
                $stmt->bindValue(5, $c['deleted'] ? 1 : 0, PDO::PARAM_INT);
                $stmt->bindValue(6, $seq, PDO::PARAM_INT);
                $stmt->bindValue(7, $c['data'] === null ? 0 : strlen($c['data']), PDO::PARAM_INT);
                $stmt->bindValue(8, $c['data'], $c['data'] === null ? PDO::PARAM_NULL : PDO::PARAM_LOB);
                $stmt->bindValue(9, $now);
                $stmt->execute();
            }
            Db::run('UPDATE users SET seq = ? WHERE id = ?', [$seq, $user['id']]);
            return ['cursor' => $seq, 'epoch' => (int) $state['epoch']];
        });
    }

    /** Item counts per kind and total stored bytes (deleted items not counted). The app uses bytes to size a
     *  new device's first download; the quota is deliberately not exposed. */
    public static function usage(int $userId): array
    {
        $kinds = [];
        $total = 0;
        foreach (Db::all('SELECT kind, COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM items WHERE user_id = ? AND deleted = 0 GROUP BY kind', [$userId]) as $r) {
            $kinds[$r['kind']] = (int) $r['n'];
            $total += (int) $r['b'];
        }
        return ['kinds' => (object) $kinds, 'bytes' => $total];
    }

    /**
     * Deletes the cloud copy and starts a new epoch, so devices know their sync state is gone. Every sign-in of the
     * account ends too, this one included: any device still signed in would upload its own copy again.
     */
    public static function wipe(array $user): array
    {
        Db::tx(static function () use ($user): void {
            // the user row first, as in push(), so the two wait for each other instead of deadlocking
            Db::run('UPDATE users SET epoch = epoch + 1, seq = 0 WHERE id = ?', [$user['id']]);
            Db::run('DELETE FROM items WHERE user_id = ?', [$user['id']]);
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$user['id']]);
        });
        return ['ok' => true];
    }
}
