/**
 * Database Module Exports
 * Central entry point for all database-related functionality
 */

// Supabase (Remote)
export * from './supabase/client';

// Local SQLite (Offline-First)
export * from './local/schema';
export * from './local/database';

// Types
export * from '@/types/database';