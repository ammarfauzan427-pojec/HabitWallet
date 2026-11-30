-- 001_initial_schema.sql
-- HabitWallet: Initial database schema for 6 core tables
-- Compatible with Supabase (PostgreSQL) and mirrors local SQLite schema

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- users table
-- ============================================================================
CREATE TABLE public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    full_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_synced BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- wallets table
-- ============================================================================
CREATE TABLE public.wallets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'ewallet', 'other')),
    currency TEXT NOT NULL DEFAULT 'IDR',
    balance NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_synced BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- transactions table
-- ============================================================================
CREATE TABLE public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    wallet_id UUID NOT NULL REFERENCES public.wallets(id) ON DELETE CASCADE,
    habit_id UUID, -- nullable, linked to habits if transaction is from habit tax/reward
    type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'habit_tax', 'habit_reward', 'transfer')),
    category TEXT NOT NULL,
    amount NUMERIC(15, 2) NOT NULL CHECK (amount > 0),
    description TEXT,
    transaction_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_synced BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- habits table
-- ============================================================================
CREATE TABLE public.habits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    wallet_id UUID REFERENCES public.wallets(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    frequency_type TEXT NOT NULL CHECK (frequency_type IN ('daily', 'weekly', 'monthly', 'custom')),
    frequency_config JSONB NOT NULL DEFAULT '{}', -- e.g., {"days": [1,3,5]} for custom
    target_count INTEGER NOT NULL DEFAULT 1,
    streak_count INTEGER NOT NULL DEFAULT 0,
    longest_streak INTEGER NOT NULL DEFAULT 0,
    last_completed_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    reminder_time TIME, -- local time for notification
    reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_synced BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- habit_logs table
-- ============================================================================
CREATE TABLE public.habit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    habit_id UUID NOT NULL REFERENCES public.habits(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_date DATE GENERATED ALWAYS AS (DATE(completed_at AT TIME ZONE 'UTC')) STORED,
    is_missed BOOLEAN NOT NULL DEFAULT FALSE,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_synced BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (habit_id, completed_date) -- one log per habit per day (UTC)
);

-- ============================================================================
-- habit_finance_rules table
-- ============================================================================
CREATE TABLE public.habit_finance_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    habit_id UUID NOT NULL REFERENCES public.habits(id) ON DELETE CASCADE,
    rule_type TEXT NOT NULL CHECK (rule_type IN ('tax_on_miss', 'reward_on_complete', 'reward_on_streak')),
    trigger_condition JSONB NOT NULL DEFAULT '{}', -- e.g., {"streak": 7} for streak reward
    amount NUMERIC(15, 2) NOT NULL CHECK (amount > 0),
    wallet_id UUID NOT NULL REFERENCES public.wallets(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'habit',
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_synced BOOLEAN NOT NULL DEFAULT FALSE
);

-- ============================================================================
-- Indexes for performance
-- ============================================================================
CREATE INDEX idx_wallets_user_id ON public.wallets(user_id);
CREATE INDEX idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX idx_transactions_wallet_id ON public.transactions(wallet_id);
CREATE INDEX idx_transactions_habit_id ON public.transactions(habit_id);
CREATE INDEX idx_transactions_date ON public.transactions(transaction_date);
CREATE INDEX idx_habits_user_id ON public.habits(user_id);
CREATE INDEX idx_habits_wallet_id ON public.habits(wallet_id);
CREATE INDEX idx_habit_logs_habit_id ON public.habit_logs(habit_id);
CREATE INDEX idx_habit_logs_user_id ON public.habit_logs(user_id);
CREATE INDEX idx_habit_logs_completed_at ON public.habit_logs(completed_at);
CREATE INDEX idx_habit_finance_rules_habit_id ON public.habit_finance_rules(habit_id);

-- ============================================================================
-- Row-Level Security (RLS)
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.habit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.habit_finance_rules ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- RLS Policies
-- ============================================================================

-- users: users can only see their own record
CREATE POLICY "users_select_own" ON public.users
    FOR SELECT USING (auth.uid() = id);

CREATE POLICY "users_update_own" ON public.users
    FOR UPDATE USING (auth.uid() = id);

-- wallets: users can only access their own wallets
CREATE POLICY "wallets_select_own" ON public.wallets
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "wallets_insert_own" ON public.wallets
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "wallets_update_own" ON public.wallets
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "wallets_delete_own" ON public.wallets
    FOR DELETE USING (auth.uid() = user_id);

-- transactions: users can only access their own transactions
CREATE POLICY "transactions_select_own" ON public.transactions
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "transactions_insert_own" ON public.transactions
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "transactions_update_own" ON public.transactions
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "transactions_delete_own" ON public.transactions
    FOR DELETE USING (auth.uid() = user_id);

-- habits: users can only access their own habits
CREATE POLICY "habits_select_own" ON public.habits
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "habits_insert_own" ON public.habits
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "habits_update_own" ON public.habits
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "habits_delete_own" ON public.habits
    FOR DELETE USING (auth.uid() = user_id);

-- habit_logs: users can only access their own logs
CREATE POLICY "habit_logs_select_own" ON public.habit_logs
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "habit_logs_insert_own" ON public.habit_logs
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "habit_logs_update_own" ON public.habit_logs
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "habit_logs_delete_own" ON public.habit_logs
    FOR DELETE USING (auth.uid() = user_id);

-- habit_finance_rules: users can only access rules for their own habits
CREATE POLICY "habit_finance_rules_select_own" ON public.habit_finance_rules
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_finance_rules.habit_id
            AND h.user_id = auth.uid()
        )
    );

CREATE POLICY "habit_finance_rules_insert_own" ON public.habit_finance_rules
    FOR INSERT WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_finance_rules.habit_id
            AND h.user_id = auth.uid()
        )
    );

CREATE POLICY "habit_finance_rules_update_own" ON public.habit_finance_rules
    FOR UPDATE USING (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_finance_rules.habit_id
            AND h.user_id = auth.uid()
        )
    );

CREATE POLICY "habit_finance_rules_delete_own" ON public.habit_finance_rules
    FOR DELETE USING (
        EXISTS (
            SELECT 1 FROM public.habits h
            WHERE h.id = habit_finance_rules.habit_id
            AND h.user_id = auth.uid()
        )
    );

-- ============================================================================
-- Triggers for updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trigger_wallets_updated_at
    BEFORE UPDATE ON public.wallets
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trigger_transactions_updated_at
    BEFORE UPDATE ON public.transactions
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trigger_habits_updated_at
    BEFORE UPDATE ON public.habits
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trigger_habit_logs_updated_at
    BEFORE UPDATE ON public.habit_logs
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trigger_habit_finance_rules_updated_at
    BEFORE UPDATE ON public.habit_finance_rules
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();