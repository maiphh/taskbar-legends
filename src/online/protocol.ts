import { z } from 'zod';
import { gearSchema, itemIdSchema, runeIdSchema, runeSchema, stateSchema, ticketTypeSchema } from '../core/model';
import { altarOfferSchema } from '../config';
import type { EventData } from '../core/model';
import type { applyOffline } from '../core/save';

const integer = z.number().int().nonnegative().safe();
export const walletSchema = z.object({ gold: integer, tickets: integer, eliteTickets: integer, shards: integer, materials: z.object({ tomes: integer, rations: z.object({ basic: integer, fine: integer, rich: integer }).strict() }).strict() }).strict();
export type Wallet = z.infer<typeof walletSchema>;
export const itemsSchema = z.object({ gear: z.array(gearSchema), runes: z.array(runeSchema) }).strict();
export type Items = z.infer<typeof itemsSchema>;
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pull'), ticket: ticketTypeSchema.default('normal') }).strict(),
  z.object({ type: z.literal('gear_enhance'), gear_id: itemIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]).optional() }).strict(),
  z.object({ type: z.literal('rune_enhance'), rune_id: runeIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]).optional() }).strict(),
  z.object({ type: z.literal('stage_claim'), stage: z.number().int().positive(), clears: z.number().int().positive().max(100), gold: integer, xp: integer }).strict(),
  z.object({ type: z.literal('offline_claim') }).strict(),
  z.object({ type: z.literal('evolve_hero'), hero_id: z.string().min(1).max(64), rank: z.number().int().min(1).max(6) }).strict(),
  z.object({ type: z.literal('feed_rations'), hero_id: z.string().min(1).max(64), mode: z.enum(['one', 'next', 'cap']), size: z.enum(['basic', 'fine', 'rich']).optional() }).strict(),
  z.object({ type: z.literal('altar_buy'), day: integer, refresh: integer, offer: altarOfferSchema }).strict(),
  z.object({ type: z.literal('altar_refresh'), day: integer, refresh: integer }).strict(),
  z.object({ type: z.literal('hero_release'), hero_id: z.string().min(1).max(64) }).strict(),
  z.object({ type: z.literal('skill_rank'), hero_id: z.string().min(1).max(64), rank: z.number().int().min(1).max(8) }).strict(),
  z.object({ type: z.literal('claim_quest'), id: z.string().min(1).max(64), day: integer }).strict(),
]);
export type Command = z.infer<typeof commandSchema>;
export const syncRequestSchema = z.object({ base_revision: integer, idempotency_key: z.string().min(8).max(128), client_id: z.string().min(1).max(128), snapshot: stateSchema.optional(), commands: z.array(commandSchema).max(32) }).strict();
export type SyncRequest = z.infer<typeof syncRequestSchema>;
const enhanceAttemptSchema = z.object({ success: z.boolean(), cost: integer, from: integer, to: integer }).strict();
const autoSummarySchema = z.object({ from: integer, to: integer, attempts: integer, successes: integer, failures: integer, goldSpent: integer, stop: z.enum(['target', 'gold', 'max', 'safety']) }).strict();
export const commandResultSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pull'), result: z.object({ event: z.custom<Extract<EventData, { type: 'pull' }> | null>() }).strict() }).strict(),
  z.object({ type: z.literal('gear_enhance'), result: z.union([enhanceAttemptSchema, autoSummarySchema.extend({ gearId: itemIdSchema, target: integer }).strict()]) }).strict(),
  z.object({ type: z.literal('rune_enhance'), result: z.union([enhanceAttemptSchema, autoSummarySchema]) }).strict(),
  z.object({ type: z.literal('stage_claim'), result: z.object({ stage: integer, clears: integer, first: z.boolean(), gold: integer, xp: integer }).strict() }).strict(),
  z.object({ type: z.literal('offline_claim'), result: z.custom<ReturnType<typeof applyOffline>>() }).strict(),
  z.object({ type: z.literal('evolve_hero'), result: z.object({ hero_id: z.string(), rank: integer, gold: integer, stones_left: integer }).strict() }).strict(),
  z.object({ type: z.literal('feed_rations'), result: z.object({ hero_id: z.string(), level: integer, xp: integer, spent: z.object({ basic: integer, fine: integer, rich: integer }).strict() }).strict() }).strict(),
  z.object({ type: z.literal('altar_buy'), result: z.object({ offer: altarOfferSchema }).strict() }).strict(),
  z.object({ type: z.literal('altar_refresh'), result: z.object({ refresh: integer }).strict() }).strict(),
  z.object({ type: z.literal('hero_release'), result: z.object({ hero_id: z.string(), shards: integer, tomes: integer }).strict() }).strict(),
  z.object({ type: z.literal('skill_rank'), result: z.object({ hero_id: z.string(), rank: integer }).strict() }).strict(),
  z.object({ type: z.literal('claim_quest'), result: z.object({ id: z.string(), gold: integer, tickets: integer, elite: integer, shards: integer, basic: integer }).strict() }).strict(),
]);
export type CommandResult = z.infer<typeof commandResultSchema>;
export const saveResponseSchema = z.object({ revision: integer, state: stateSchema, wallet: walletSchema, items: itemsSchema, server_time_ms: integer }).strict();
export type SaveResponse = z.infer<typeof saveResponseSchema>;
export const syncResponseSchema = saveResponseSchema.extend({ results: z.array(commandResultSchema) }).strict();
export type SyncResponse = z.infer<typeof syncResponseSchema>;
export const errorCodeSchema = z.enum(['invalid_request', 'unauthorized', 'forbidden', 'not_found', 'stale_revision', 'idempotency_mismatch', 'insufficient_funds', 'rate_limited', 'offline_required', 'invalid_claim', 'invalid_command', 'internal_error']);
export type ErrorCode = z.infer<typeof errorCodeSchema>;
export const errorResponseSchema = z.object({ error: errorCodeSchema, message: z.string(), server: saveResponseSchema.optional() }).strict();
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export const guestResponseSchema = z.object({ player_id: z.string().uuid(), token: z.string(), ...saveResponseSchema.shape }).strict();
export type GuestResponse = z.infer<typeof guestResponseSchema>;
export const guestRequestSchema = z.object({}).strict();
export type GuestRequest = z.infer<typeof guestRequestSchema>;
export const linkRequestSchema = z.object({ jwt: z.string().min(1) }).strict();
export type LinkRequest = z.infer<typeof linkRequestSchema>;
export const linkResponseSchema = guestResponseSchema;
export type LinkResponse = z.infer<typeof linkResponseSchema>;
export const meResponseSchema = z.object({ player_id: z.string().uuid(), auth_user_id: z.string().nullable(), created_at: z.string() }).strict();
export type MeResponse = z.infer<typeof meResponseSchema>;
export const timeResponseSchema = z.object({ server_time_ms: integer }).strict();
export type TimeResponse = z.infer<typeof timeResponseSchema>;
/** Each shortcut POST uses {base_revision, idempotency_key, client_id, ...the command's fields}. */
export const commandRequestSchema = z.object({ base_revision: integer, idempotency_key: z.string().min(8).max(128), client_id: z.string().min(1).max(128) }).strict();

export const pullRequestSchema = commandRequestSchema.extend({ ticket: ticketTypeSchema.default('normal') }).strict();
export const gearEnhanceRequestSchema = commandRequestSchema.extend({ gear_id: itemIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]).optional() }).strict();
export const runeEnhanceRequestSchema = commandRequestSchema.extend({ rune_id: runeIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]).optional() }).strict();
export const stageClaimRequestSchema = commandRequestSchema.extend({ stage: z.number().int().positive(), clears: z.number().int().positive().max(100), gold: integer, xp: integer }).strict();
export const offlineClaimRequestSchema = commandRequestSchema;
export type PullRequest = z.infer<typeof pullRequestSchema>;
export type GearEnhanceRequest = z.infer<typeof gearEnhanceRequestSchema>;
export type RuneEnhanceRequest = z.infer<typeof runeEnhanceRequestSchema>;
export type StageClaimRequest = z.infer<typeof stageClaimRequestSchema>;
export type OfflineClaimRequest = z.infer<typeof offlineClaimRequestSchema>;
/** HTTP body variants when Idempotency-Key is supplied in the header. The Worker resolves the header before parsing SyncRequest. */
export const syncTransportRequestSchema = syncRequestSchema.omit({ idempotency_key: true }).extend({ idempotency_key: z.string().min(8).max(128).optional() }).strict();
export type SyncTransportRequest = z.infer<typeof syncTransportRequestSchema>;
export const pullTransportRequestSchema = pullRequestSchema.omit({ idempotency_key: true }).extend({ idempotency_key: z.string().min(8).max(128).optional() }).strict();
export const gearEnhanceTransportRequestSchema = gearEnhanceRequestSchema.omit({ idempotency_key: true }).extend({ idempotency_key: z.string().min(8).max(128).optional() }).strict();
export const runeEnhanceTransportRequestSchema = runeEnhanceRequestSchema.omit({ idempotency_key: true }).extend({ idempotency_key: z.string().min(8).max(128).optional() }).strict();
export const stageClaimTransportRequestSchema = stageClaimRequestSchema.omit({ idempotency_key: true }).extend({ idempotency_key: z.string().min(8).max(128).optional() }).strict();
export const offlineClaimTransportRequestSchema = offlineClaimRequestSchema.omit({ idempotency_key: true }).extend({ idempotency_key: z.string().min(8).max(128).optional() }).strict();
