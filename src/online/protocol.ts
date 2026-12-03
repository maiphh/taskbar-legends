import { z } from 'zod';
import { gearSchema, itemIdSchema, runeIdSchema, runeSchema, stateSchema, ticketTypeSchema } from '../core/model';

const integer = z.number().int().nonnegative().safe();
export const walletSchema = z.object({ gold: integer, tickets: integer, eliteTickets: integer, shards: integer }).strict();
export type Wallet = z.infer<typeof walletSchema>;
export const itemsSchema = z.object({ gear: z.array(gearSchema), runes: z.array(runeSchema) }).strict();
export type Items = z.infer<typeof itemsSchema>;
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pull'), ticket: ticketTypeSchema.default('normal') }).strict(),
  z.object({ type: z.literal('gear_enhance'), gear_id: itemIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]).optional() }).strict(),
  z.object({ type: z.literal('rune_enhance'), rune_id: runeIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]).optional() }).strict(),
  z.object({ type: z.literal('stage_claim'), stage: z.number().int().positive(), clears: z.number().int().positive().max(100), gold: integer, xp: integer }).strict(),
  z.object({ type: z.literal('offline_claim') }).strict(),
]);
export type Command = z.infer<typeof commandSchema>;
export const syncRequestSchema = z.object({ base_revision: integer, idempotency_key: z.string().min(8).max(128), client_id: z.string().min(1).max(128), snapshot: stateSchema.optional(), commands: z.array(commandSchema).max(32) }).strict();
export type SyncRequest = z.infer<typeof syncRequestSchema>;
export const commandResultSchema = z.object({ type: z.enum(['pull', 'gear_enhance', 'rune_enhance', 'stage_claim', 'offline_claim']), result: z.unknown() }).strict();
export const saveResponseSchema = z.object({ revision: integer, state: stateSchema, wallet: walletSchema, items: itemsSchema, server_time_ms: integer }).strict();
export type SaveResponse = z.infer<typeof saveResponseSchema>;
export const syncResponseSchema = saveResponseSchema.extend({ results: z.array(z.object({ type: z.string(), result: z.unknown() }).strict()) }).strict();
export type SyncResponse = z.infer<typeof syncResponseSchema>;
export const errorCodeSchema = z.enum(['invalid_request', 'unauthorized', 'forbidden', 'not_found', 'stale_revision', 'idempotency_mismatch', 'insufficient_funds', 'rate_limited', 'offline_required', 'invalid_claim', 'invalid_command', 'internal_error']);
export type ErrorCode = z.infer<typeof errorCodeSchema>;
export const errorResponseSchema = z.object({ error: errorCodeSchema, message: z.string(), server: saveResponseSchema.optional() }).strict();
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export const guestResponseSchema = z.object({ player_id: z.string().uuid(), token: z.string(), ...saveResponseSchema.shape }).strict();
export type GuestResponse = z.infer<typeof guestResponseSchema>;
export const linkRequestSchema = z.object({ jwt: z.string().min(1) }).strict();
export const meResponseSchema = z.object({ player_id: z.string().uuid(), auth_user_id: z.string().nullable(), created_at: z.string() }).strict();
export const timeResponseSchema = z.object({ server_time_ms: integer }).strict();
/** Each shortcut POST uses {base_revision, idempotency_key, client_id, ...the command's fields}. */
export const commandRequestSchema = z.object({ base_revision: integer, idempotency_key: z.string().min(8).max(128), client_id: z.string().min(1).max(128) }).strict();
