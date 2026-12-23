<?php
declare(strict_types=1);

final class Account
{
    public static function me(array $user): array
    {
        return [
            'user' => ['id' => $user['id'], 'email' => $user['email'], 'createdAt' => $user['created_at']],
            'usage' => Sync::usage($user['id']),
            'deleted' => (object) Sync::deletedCounts($user['id']),
            'sessions' => (int) Db::value('SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at > ?', [$user['id'], now_utc()]),
        ];
    }

    /** Deletes the account, its data and every sign-in. */
    public static function delete(array $user): array
    {
        Db::tx(static function () use ($user): void {
            // items and sessions go with the user (ON DELETE CASCADE); deleted explicitly too, in case
            // the tables were created without foreign keys
            Db::run('DELETE FROM items WHERE user_id = ?', [$user['id']]);
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$user['id']]);
            Db::run('DELETE FROM login_codes WHERE email = ?', [$user['email']]);
            Db::run('DELETE FROM users WHERE id = ?', [$user['id']]);
        });
        return ['ok' => true];
    }
}
