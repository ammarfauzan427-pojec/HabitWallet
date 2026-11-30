-- 002_habit_finance_evaluation.sql
-- Migrasi untuk evaluasi Habit Tax dan Reward harian di server
-- Aktifkan pg_cron untuk menjalankan evaluasi otomatis setiap hari

-- ============================================================================
-- Enable pg_cron extension
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ============================================================================
-- Fungsi evaluasi Habit Tax (dipanggil oleh pg_cron setiap hari UTC)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.evaluate_habit_tax_daily()
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    rec record;
    rule record;
    habit_record record;
    wallet_record record;
    tx_id uuid;
BEGIN
    -- Iterasi semua habit yang aktif dan memiliki aturan tax_on_miss
    FOR rec IN
        SELECT h.id AS habit_id, h.user_id, h.wallet_id, h.streak_count,
               h.last_completed_at, h.frequency_type, h.frequency_config
        FROM public.habits h
        WHERE h.is_active = true
    LOOP
        -- Cek apakah habit sudah dicatat hari ini (UTC)
        IF EXISTS (
            SELECT 1 FROM public.habit_logs hl
            WHERE hl.habit_id = rec.habit_id
              AND hl.completed_at >= CURRENT_DATE
              AND hl.completed_at < CURRENT_DATE + INTERVAL '1 day'
              AND hl.is_missed = false
        ) THEN
            -- Habit sudah selesai hari ini, lewati
            CONTINUE;
        END IF;

        -- Cek apakah ada aturan tax_on_miss untuk habit ini
        FOR rule IN
            SELECT r.id AS rule_id, r.amount, r.wallet_id AS tax_wallet_id
            FROM public.habit_finance_rules r
            WHERE r.habit_id = rec.habit_id
              AND r.rule_type = 'tax_on_miss'
              AND r.is_active = true
        LOOP
            -- Buat transaksi habit tax
            tx_id := gen_random_uuid();

            INSERT INTO public.transactions (
                id, user_id, wallet_id, habit_id, type, category,
                amount, description, transaction_date, created_at,
                updated_at, is_synced
            ) VALUES (
                tx_id, rec.user_id, rule.tax_wallet_id, rec.habit_id,
                'habit_tax', 'habit',
                rule.amount,
                'Habit Tax: kebiasaan terlewat (' || rec.habit_id || ')',
                NOW(), NOW(), NOW(), false
            );

            -- Kurangi saldo dari wallet yang ditentukan untuk tax
            UPDATE public.wallets
            SET balance = balance - rule.amount,
                updated_at = NOW()
            WHERE id = rule.tax_wallet_id;

            -- Reset streak habit
            UPDATE public.habits
            SET streak_count = 0,
                updated_at = NOW()
            WHERE id = rec.habit_id;
        END LOOP;
    END LOOP;
END;
$$;

-- ============================================================================
-- Fungsi evaluasi Reward streak (dipanggil saat user menyelesaikan habit)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.evaluate_habit_reward(
    p_habit_id uuid,
    p_user_id uuid
)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    rule record;
    wallet_record record;
    tx_id uuid;
BEGIN
    -- Cek aturan reward_on_streak untuk habit ini
    FOR rule IN
        SELECT r.id AS rule_id, r.amount, r.wallet_id AS reward_wallet_id,
               r.trigger_condition
        FROM public.habit_finance_rules r
        WHERE r.habit_id = p_habit_id
          AND r.rule_type = 'reward_on_streak'
          AND r.is_active = true
    LOOP
        -- Cek apakah streak memenuhi trigger_condition
        -- trigger_condition contoh: {"streak": 7}
        DECLARE
            target_streak int;
        BEGIN
            target_streak := (rule.trigger_condition->>'streak')::int;

            -- Cek streak habit saat ini
            IF (SELECT streak_count FROM public.habits WHERE id = p_habit_id) >= target_streak THEN
                -- Buat transaksi reward
                tx_id := gen_random_uuid();

                INSERT INTO public.transactions (
                    id, user_id, wallet_id, habit_id, type, category,
                    amount, description, transaction_date, created_at,
                    updated_at, is_synced
                ) VALUES (
                    tx_id, p_user_id, rule.reward_wallet_id, p_habit_id,
                    'habit_reward', 'habit',
                    rule.amount,
                    'Habit Reward: streak target tercapai',
                    NOW(), NOW(), NOW(), false
                );

                -- Tambah saldo ke wallet reward
                UPDATE public.wallets
                SET balance = balance + rule.amount,
                    updated_at = NOW()
                WHERE id = rule.reward_wallet_id;
            END IF;
        END;
    END LOOP;
END;
$$;

-- ============================================================================
-- Jadwalkan evaluasi Habit Tax setiap hari pukul 00:00 UTC via pg_cron
-- ============================================================================
SELECT cron.schedule(
    'evaluate-habit-tax-daily',
    '0 0 * * *', -- Setiap hari 00:00 UTC
    $$SELECT public.evaluate_habit_tax_daily();$$
);

-- ============================================================================
-- Komentar dokumentasi
-- ============================================================================
COMMENT ON FUNCTION public.evaluate_habit_tax_daily() IS 'Mengevaluasi Habit Tax harian untuk semua habit aktif yang terlewat. Dipanggil oleh pg_cron setiap hari 00:00 UTC.';
COMMENT ON FUNCTION public.evaluate_habit_reward(uuid, uuid) IS 'Mengevaluasi Reward saat habit diselesaikan. Dipanggil dari aplikasi setelah habit_log dibuat.';