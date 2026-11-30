-- 003_security_and_server_time.sql
-- Audit keamanan: perkuat RLS (WITH CHECK), izinkan insert user sendiri, dan
-- sediakan timestamp server (UTC) untuk validasi streak/Habit Tax saat sinkronisasi.

-- ============================================================================
-- Timestamp server — sumber waktu otoritatif untuk klien offline-first.
-- Klien memanggil RPC ini saat online; saat offline memakai waktu lokal hanya
-- sebagai optimis, lalu dikoreksi saat sinkronisasi berikutnya.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.server_now()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT NOW();
$$;

GRANT EXECUTE ON FUNCTION public.server_now() TO anon, authenticated;

COMMENT ON FUNCTION public.server_now() IS
    'Authoritative UTC server time used by the mobile client for habit streaks and Habit Tax validation.';

-- ============================================================================
-- RLS: users
-- ============================================================================
DROP POLICY IF EXISTS "users_update_own" ON public.users;
CREATE POLICY "users_update_own" ON public.users
    FOR UPDATE USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "users_insert_own" ON public.users;
CREATE POLICY "users_insert_own" ON public.users
    FOR INSERT WITH CHECK (auth.uid() = id);

-- ============================================================================
-- RLS: wallets
-- ============================================================================
DROP POLICY IF EXISTS "wallets_update_own" ON public.wallets;
CREATE POLICY "wallets_update_own" ON public.wallets
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- RLS: transactions
-- ============================================================================
DROP POLICY IF EXISTS "transactions_update_own" ON public.transactions;
CREATE POLICY "transactions_update_own" ON public.transactions
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.wallets w
            WHERE w.id = wallet_id AND w.user_id = auth.uid()
        )
    );

-- ============================================================================
-- RLS: habits
-- ============================================================================
DROP POLICY IF EXISTS "habits_update_own" ON public.habits;
CREATE POLICY "habits_update_own" ON public.habits
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (
        auth.uid() = user_id
        AND (
            wallet_id IS NULL OR EXISTS (
                SELECT 1 FROM public.wallets w
                WHERE w.id = wallet_id AND w.user_id = auth.uid()
            )
        )
    );

-- ============================================================================
-- RLS: habit_logs
-- ============================================================================
DROP POLICY IF EXISTS "habit_logs_insert_own" ON public.habit_logs;
CREATE POLICY "habit_logs_insert_own" ON public.habit_logs
    FOR INSERT WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_id AND h.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "habit_logs_update_own" ON public.habit_logs;
CREATE POLICY "habit_logs_update_own" ON public.habit_logs
    FOR UPDATE USING (auth.uid() = user_id)
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_id AND h.user_id = auth.uid()
        )
    );

-- ============================================================================
-- RLS: habit_finance_rules
-- ============================================================================
DROP POLICY IF EXISTS "habit_finance_rules_insert_own" ON public.habit_finance_rules;
CREATE POLICY "habit_finance_rules_insert_own" ON public.habit_finance_rules
    FOR INSERT WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_id AND h.user_id = auth.uid()
        )
        AND EXISTS (
            SELECT 1 FROM public.wallets w
            WHERE w.id = wallet_id AND w.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "habit_finance_rules_update_own" ON public.habit_finance_rules;
CREATE POLICY "habit_finance_rules_update_own" ON public.habit_finance_rules
    FOR UPDATE USING (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_id AND h.user_id = auth.uid()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_id AND h.user_id = auth.uid()
        )
        AND EXISTS (
            SELECT 1 FROM public.wallets w
            WHERE w.id = wallet_id AND w.user_id = auth.uid()
        )
    );

-- ============================================================================
-- Idempotensi Habit Tax: cegah dobel denda untuk tanggal yang sama.
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_habit_tax_unique_day
    ON public.transactions (habit_id, (transaction_date AT TIME ZONE 'UTC')::date)
    WHERE type = 'habit_tax' AND habit_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_habit_reward_unique_day
    ON public.transactions (habit_id, (transaction_date AT TIME ZONE 'UTC')::date)
    WHERE type = 'habit_reward' AND habit_id IS NOT NULL;
