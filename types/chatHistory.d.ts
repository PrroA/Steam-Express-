import type { ShoppingContext } from './backend';

export type Thread = { id: string; title: string; version: number };
export type Turn = { question: string; reply: string };
export type ResumeChat = { context?: ShoppingContext; dialogue?: { pending?: string; lastReply: string } };
export type Transcript = ResumeChat & { turns: Turn[] };
