<?php
declare(strict_types=1);

/**
 * Stores and returns the user's synced items. The app decides what an item is; the server only keeps the
 * latest version of each (kind, key) and numbers every change with the user's `seq`, so a device can ask
 * for "everything since change N".
 */
final class Sync
{
    public const KINDS = ['game', 'review', 'annotation', 'gameMark', 'setting', 'puzzleAttempt', 'puzzleRun', 'puzzleCard', 'puzzleSet', 'openingDrill', 'repertoire', 'analysis', 'pref'];
    private const PULL_BYTES = 4 * 1024 * 1024;
    /**
     * Kinds whose deleted items keep their data for KEEP_DAYS, so that they can be restored: work that cannot be fetched
     * again. The row is a tombstone (deleted = 1) all the same, and `updated_at` is when it was deleted. The kept data
     * counts towards the quota, but gives way to new data.
     */
    private const KEPT = ['review', 'annotation'];
    private const KEEP_DAYS = 30;
    /** Rows that can be restored, with the user and the oldest time as parameters. */
    private const RESTORABLE = "user_id = ? AND kind IN ('review', 'annotation') AND deleted = 1 AND size > 0 AND updated_at >= ?";
    /** `data`, but not what is kept of a deleted item. */
    private const LIVE_DATA = 'IF(deleted = 1, NULL, data) AS data';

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

        $rows = Db::all('SELECT kind, item_key, stamp, deleted, seq, ' . self::LIVE_DATA . ' FROM items WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ' . $limit,
            [$user['id'], $since]);
        $items = [];
        // A device that starts from zero gets the settings (usernames) with the first games, wherever they are in the
        // order, or nothing would count as the user's own until the end. They come again in their place, unchanged.
        if ($clientEpoch !== $epoch) {
            foreach (Db::all("SELECT kind, item_key, stamp, deleted, seq, data FROM items WHERE user_id = ? AND kind = 'setting' AND deleted = 0", [$user['id']]) as $r) {
                $items[] = self::wire($r);
            }
        }
        $first = true;
        $bytes = 0;
        $cursor = $since;
        $cut = false;
        foreach ($rows as $r) {
            $size = $r['data'] === null ? 0 : strlen($r['data']);
            if (!$first && $bytes + $size > self::PULL_BYTES) { $cut = true; break; }
            $first = false;
            $bytes += $size;
            $items[] = self::wire($r);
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

    /** An item as the app gets it. */
    private static function wire(array $row): array
    {
        return [
            'kind' => $row['kind'],
            'key' => $row['item_key'],
            'stamp' => $row['stamp'],
            'deleted' => (bool) $row['deleted'],
            'data' => $row['data'] === null ? null : base64_encode($row['data']),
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

        $added = array_sum(array_map(static fn ($c) => $c['data'] === null ? 0 : strlen($c['data']), $clean));
        // 200: about what a row takes besides its data, so that many tiny items count too
        $kb = (int) ceil(($added + 200 * count($clean)) / 1024);
        RateLimit::add('upload', (string) $user['id'], $kb, (int) cfg('limits.upload_mb_per_day', 1500) * 1024, 86400,
            'This account has uploaded too much today.');
        if ($added > 0) Storage::requireSpace();

        return Db::tx(static function () use ($user, $clean, $added, $epoch): array {
            // locks the user row, so pushes from two devices are applied one after the other
            $state = Db::one('SELECT seq, epoch FROM users WHERE id = ? FOR UPDATE', [$user['id']]);
            if ((int) $state['epoch'] !== $epoch) {
                throw new ApiError(409, 'epoch_changed', 'The cloud copy was reset. Sync again.');
            }
            if (!$clean) return ['cursor' => (int) $state['seq'], 'epoch' => (int) $state['epoch']];

            // quota: current usage, minus what these items replace, plus what they add
            $usage = (int) Db::value('SELECT COALESCE(SUM(size), 0) FROM items WHERE user_id = ?', [$user['id']]);
            $replaced = 0; // of live items
            $history = 0; // data kept of items that were deleted before
            $known = [];
            foreach (array_chunk($clean, 200) as $chunk) {
                $where = implode(' OR ', array_fill(0, count($chunk), '(kind = ? AND item_key = ?)'));
                $params = [$user['id']];
                foreach ($chunk as $c) { $params[] = $c['kind']; $params[] = $c['key']; }
                foreach (Db::all("SELECT kind, item_key, deleted, size FROM items WHERE user_id = ? AND ($where)", $params) as $r) {
                    $known[$r['kind'] . "\0" . $r['item_key']] = (int) $r['size'];
                    if ($r['deleted']) $history += (int) $r['size'];
                    else $replaced += (int) $r['size'];
                }
            }
            $quota = (int) cfg('limits.quota_bytes', 1000 * 1024 * 1024);
            $kept = 0; // what this push deletes and is to be kept
            foreach ($clean as $c) {
                if (self::keeps($c)) $kept += $known[$c['kind'] . "\0" . $c['key']] ?? 0;
            }
            // what was deleted must not take the place of what is stored now
            $keep = $usage - $replaced - $history + $added + $kept <= $quota;
            if (!$keep) {
                $usage -= (int) Db::value('SELECT COALESCE(SUM(size), 0) FROM items WHERE user_id = ? AND deleted = 1', [$user['id']]);
                Db::run('UPDATE items SET data = NULL, size = 0 WHERE user_id = ? AND deleted = 1 AND size > 0', [$user['id']]);
            } else {
                $replaced += $history;
            }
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
            // deleted again (by a second device): the time of the first delete stays. MySQL assigns from left to right
            $hide = Db::pdo()->prepare('UPDATE items SET updated_at = IF(deleted = 1, updated_at, ?), deleted = 1, seq = ?
                                         WHERE user_id = ? AND kind = ? AND item_key = ?');
            foreach ($clean as $c) {
                // no other device can know this item, so none needs to hear that it is gone
                if ($c['deleted'] && !isset($known[$c['kind'] . "\0" . $c['key']])) continue;
                $seq++;
                if ($keep && self::keeps($c)) {
                    $hide->execute([$now, $seq, $user['id'], $c['kind'], $c['key']]);
                    continue;
                }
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

    /** Whether this pushed item is a delete that leaves its data on the server for a while. */
    private static function keeps(array $item): bool
    {
        return $item['deleted'] && in_array($item['kind'], self::KEPT, true);
    }

    private static function keptSince(): string
    {
        return now_utc(-self::KEEP_DAYS * 86400);
    }

    /** How many deleted items can be restored, per kind. */
    public static function deletedCounts(int $userId): array
    {
        $rows = Db::all('SELECT kind, COUNT(*) AS n FROM items WHERE ' . self::RESTORABLE . ' GROUP BY kind', [$userId, self::keptSince()]);
        return array_map('intval', array_column($rows, 'n', 'kind'));
    }

    /** The deleted items that can be restored, in pages: `after` is the last `cursor`. */
    public static function deleted(array $user): array
    {
        $limit = min(5000, max(1, (int) ($_GET['limit'] ?? 5000)));
        $after = max(0, (int) ($_GET['after'] ?? 0));
        $rows = Db::all('SELECT kind, item_key, seq, updated_at FROM items WHERE ' . self::RESTORABLE . ' AND seq > ? ORDER BY seq LIMIT ' . $limit,
            [$user['id'], self::keptSince(), $after]);
        return [
            'items' => array_map(static fn ($r) => ['kind' => $r['kind'], 'key' => $r['item_key'], 'deletedAt' => iso_utc($r['updated_at'])], $rows),
            'cursor' => $rows ? (int) end($rows)['seq'] : $after,
            'more' => count($rows) === $limit,
        ];
    }

    /** Makes deleted items live again: every device gets them with its next pull, like any other change. */
    public static function restore(array $user, array $body): array
    {
        $items = $body['items'] ?? null;
        if (!is_array($items) || !array_is_list($items)) throw new ApiError(400, 'bad_request', '"items" must be a list.');
        $max = (int) cfg('limits.max_items_per_push', 1000);
        if (count($items) > $max) throw new ApiError(413, 'too_many_items', "Send at most $max items per request.");
        return Db::tx(static function () use ($user, $items): array {
            $seq = (int) Db::one('SELECT seq FROM users WHERE id = ? FOR UPDATE', [$user['id']])['seq'];
            $restored = 0;
            $stmt = Db::pdo()->prepare('UPDATE items SET deleted = 0, seq = ?, updated_at = ? WHERE ' . self::RESTORABLE . ' AND kind = ? AND item_key = ?');
            foreach ($items as $it) {
                if (!is_array($it) || !is_string($it['kind'] ?? null) || !is_string($it['key'] ?? null)) {
                    throw new ApiError(400, 'bad_item', 'An item needs a kind and a key.');
                }
                $stmt->execute([$seq + 1, now_utc(), $user['id'], self::keptSince(), $it['kind'], $it['key']]);
                if ($stmt->rowCount()) { $seq++; $restored++; }
            }
            Db::run('UPDATE users SET seq = ? WHERE id = ?', [$seq, $user['id']]);
            return ['restored' => $restored];
        });
    }

    /** Clears the data of items deleted more than KEEP_DAYS ago; the tombstones stay. Called daily by tools/cleanup.php. */
    public static function clearDeleted(): int
    {
        $n = 0;
        // one user at a time, by the primary key, and locked in the same order as push()
        foreach (array_column(Db::all('SELECT id FROM users'), 'id') as $id) {
            $n += Db::tx(static function () use ($id): int {
                Db::one('SELECT id FROM users WHERE id = ? FOR UPDATE', [$id]);
                return Db::run("UPDATE items SET data = NULL, size = 0
                                 WHERE user_id = ? AND kind IN ('review', 'annotation') AND deleted = 1 AND size > 0 AND updated_at < ?",
                    [$id, self::keptSince()])->rowCount();
            });
        }
        return $n;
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
