-- 004_harden_functions_and_rls.sql
-- Audit keamanan lanjutan:
--  * INSERT transaction/habit hanya boleh menyasar dompet milik sendiri.
--  * Fungsi evaluasi Habit Tax/Reward tidak bisa dipanggil sembarangan klien.
--  * Evaluasi server idempoten per hari UTC dan tidak membuat saldo negatif.

-- ============================================================================
-- RLS: perketat INSERT dengan kepemilikan wallet
-- ============================================================================
DROP POLICY IF EXISTS "transactions_insert_own" ON public.transactions;
CREATE POLICY "transactions_insert_own" ON public.transactions
    FOR INSERT WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.wallets w
            WHERE w.id = wallet_id AND w.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "habits_insert_own" ON public.habits;
CREATE POLICY "habits_insert_own" ON public.habits
    FOR INSERT WITH CHECK (
        auth.uid() = user_id
        AND (
            wallet_id IS NULL OR EXISTS (
                SELECT 1 FROM public.wallets w
                WHERE w.id = wallet_id AND w.user_id = auth.uid()
            )
        )
    );

-- Saldo dompet tidak boleh negatif (Habit Tax di-clamp di aplikasi & server).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'wallets_balance_nonnegative'
          AND conrelid = 'public.wallets'::regclass
    ) THEN
        ALTER TABLE public.wallets
            ADD CONSTRAINT wallets_balance_nonnegative CHECK (balance >= 0);
    END IF;
END $$;

-- ============================================================================
-- Idempotensi Habit Tax / Reward per hari UTC (dijamin juga oleh constraint)
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_habit_tax_unique_day
    ON public.transactions (habit_id, (transaction_date AT TIME ZONE 'UTC')::date)
    WHERE type = 'habit_tax' AND habit_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_habit_reward_unique_day
    ON public.transactions (habit_id, (transaction_date AT TIME ZONE 'UTC')::date)
    WHERE type = 'habit_reward' AND habit_id IS NOT NULL;

-- ============================================================================
-- Habit Tax harian — HANYA service_role / superuser (dipanggil cron/Edge Function)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.evaluate_habit_tax_daily()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    rec record;
    rule record;
    tax_day date := (NOW() AT TIME ZONE 'UTC')::date;
BEGIN
    FOR rec IN
        SELECT h.id AS habit_id, h.user_id
        FROM public.habits h
        WHERE h.is_active = true
    LOOP
        -- Sudah diselesaikan hari ini (UTC)? Jangan denda.
        IF EXISTS (
            SELECT 1 FROM public.habit_logs hl
            WHERE hl.habit_id = rec.habit_id
              AND hl.is_missed = false
              AND (hl.completed_at AT TIME ZONE 'UTC')::date = tax_day
        ) THEN
            CONTINUE;
        END IF;

        FOR rule IN
            SELECT r.amount, r.wallet_id, w.balance
            FROM public.habit_finance_rules r
            JOIN public.wallets w ON w.id = r.wallet_id AND w.user_id = rec.user_id
            WHERE r.habit_id = rec.habit_id
              AND r.rule_type = 'tax_on_miss'
              AND r.is_active = true
            FOR UPDATE OF w
        LOOP
            -- Idempoten: maksimal satu denda per habit per hari UTC.
            IF EXISTS (
                SELECT 1 FROM public.transactions t
                WHERE t.habit_id = rec.habit_id
                  AND t.type = 'habit_tax'
                  AND (t.transaction_date AT TIME ZONE 'UTC')::date = tax_day
            ) THEN
                CONTINUE;
            END IF;

            -- Denda tidak boleh membuat saldo negatif.
            IF rule.balance IS NULL OR rule.balance < rule.amount THEN
                CONTINUE;
            END IF;

            INSERT INTO public.transactions (
                id, user_id, wallet_id, habit_id, type, category,
                amount, description, transaction_date, created_at,
                updated_at, is_synced
            ) VALUES (
                gen_random_uuid(), rec.user_id, rule.wallet_id, rec.habit_id,
                'habit_tax', 'habit_tax', rule.amount,
                'Habit Tax: kebiasaan terlewat', NOW(), NOW(), NOW(), false
            );

            UPDATE public.wallets
            SET balance = balance - rule.amount, updated_at = NOW()
            WHERE id = rule.wallet_id;

            UPDATE public.habits
            SET streak_count = 0, updated_at = NOW()
            WHERE id = rec.habit_id;
        END LOOP;
    END LOOP;
END;
$$;

-- ============================================================================
-- Reward streak — hanya lewat server/service_role, dengan validasi ownership,
-- trigger streak, dan idempotensi harian.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.evaluate_habit_reward(
    p_habit_id uuid,
    p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    rule record;
    target_streak int;
    current_streak int;
    reward_day date := (NOW() AT TIME ZONE 'UTC')::date;
BEGIN
    SELECT h.streak_count INTO current_streak
    FROM public.habits h
    WHERE h.id = p_habit_id AND h.user_id = p_user_id;

    IF current_streak IS NULL THEN
        RAISE EXCEPTION 'Habit tidak ditemukan atau bukan milik user';
    END IF;

    FOR rule IN
        SELECT r.amount, r.wallet_id, r.trigger_condition
        FROM public.habit_finance_rules r
        JOIN public.wallets w ON w.id = r.wallet_id AND w.user_id = p_user_id
        WHERE r.habit_id = p_habit_id
          AND r.rule_type = 'reward_on_streak'
          AND r.is_active = true
    LOOP
        IF (rule.trigger_condition ->> 'streak') !~ '^[0-9]+$' THEN
            CONTINUE;
        END IF;
        target_streak := (rule.trigger_condition ->> 'streak')::int;
        IF target_streak < 1 OR current_streak < target_streak THEN
            CONTINUE;
        END IF;

        IF EXISTS (
            SELECT 1 FROM public.transactions t
            WHERE t.habit_id = p_habit_id
              AND t.type = 'habit_reward'
              AND (t.transaction_date AT TIME ZONE 'UTC')::date = reward_day
        ) THEN
            CONTINUE;
        END IF;

        INSERT INTO public.transactions (
            id, user_id, wallet_id, habit_id, type, category,
            amount, description, transaction_date, created_at,
            updated_at, is_synced
        ) VALUES (
            gen_random_uuid(), p_user_id, rule.wallet_id, p_habit_id,
            'habit_reward', 'habit_reward', rule.amount,
            'Reward streak ' || target_streak || ' hari',
            NOW(), NOW(), NOW(), false
        );

        UPDATE public.wallets
        SET balance = balance + rule.amount, updated_at = NOW()
        WHERE id = rule.wallet_id;
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_habit_tax_daily() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_habit_tax_daily() TO service_role;

REVOKE ALL ON FUNCTION public.evaluate_habit_reward(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_habit_reward(uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.evaluate_habit_tax_daily() IS
    'Server-authoritative UTC Habit Tax. Service role only; idempotent per habit per UTC day.';
COMMENT ON FUNCTION public.evaluate_habit_reward(uuid, uuid) IS
    'Server-authoritative streak reward. Service role only; validates ownership and prevents duplicate daily rewards.';
