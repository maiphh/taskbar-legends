import { z } from 'zod';
import { altarOfferSchema } from '../config';
import type { Command } from './protocol';

const enhanceTarget = z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]);
const serverActionSchema = z.union([
  z.object({ type: z.literal('pull'), ticket: z.enum(['normal', 'elite']).optional() }).strict(),
  z.object({ type: z.literal('pullMany'), count: z.union([z.literal(1), z.literal(10)]), ticket: z.enum(['normal', 'elite']).optional() }).strict(),
  z.object({ type: z.literal('upgrade'), gearId: z.string().min(1) }).strict(),
  z.object({ type: z.literal('autoEnhance'), gearId: z.string().min(1), target: enhanceTarget }).strict(),
  z.object({ type: z.literal('enhanceRune'), runeId: z.string().min(1) }).strict(),
  z.object({ type: z.literal('autoEnhanceRune'), runeId: z.string().min(1), target: enhanceTarget }).strict(),
  z.object({ type: z.literal('evolveHero'), heroId: z.string().min(1), rank: z.number().int().min(1).max(6) }).strict(),
  z.object({ type: z.literal('feedRations'), heroId: z.string().min(1), mode: z.enum(['one', 'next', 'cap']), size: z.enum(['basic', 'fine', 'rich']).optional() }).strict(),
  z.object({ type: z.literal('buyAltar'), day: z.number().int().nonnegative(), refresh: z.number().int().nonnegative(), offer: altarOfferSchema }).strict(),
  z.object({ type: z.literal('refreshAltar'), day: z.number().int().nonnegative(), refresh: z.number().int().nonnegative() }).strict(),
  z.object({ type: z.literal('releaseHero'), heroId: z.string().min(1) }).strict(),
  z.object({ type: z.literal('rankSkill'), heroId: z.string().min(1), rank: z.number().int().min(1).max(8) }).strict(),
  z.object({ type: z.literal('claimQuest'), id: z.string().min(1), day: z.number().int().nonnegative() }).strict(),
]);

/** Pulls, enhances, Level Up, Evolve, Skill Tome ranks, Shard Altar actions and quest claims are server commands in online mode. Anything else stays on the local authority. */
export function serverCommandsFor(action: unknown): Command[] | null {
  const parsed = serverActionSchema.safeParse(action);
  if (!parsed.success) return null;
  const value = parsed.data;
  if (value.type === 'pull') return [{ type: 'pull', ticket: value.ticket ?? 'normal' }];
  if (value.type === 'pullMany') return Array.from({ length: value.count }, (): Command => ({ type: 'pull', ticket: value.ticket ?? 'normal' }));
  if (value.type === 'upgrade') return [{ type: 'gear_enhance', gear_id: value.gearId } as Command];
  if (value.type === 'autoEnhance') return [{ type: 'gear_enhance', gear_id: value.gearId, target: value.target } as Command];
  if (value.type === 'enhanceRune') return [{ type: 'rune_enhance', rune_id: value.runeId } as Command];
  if (value.type === 'autoEnhanceRune') return [{ type: 'rune_enhance', rune_id: value.runeId, target: value.target } as Command];
  if (value.type === 'evolveHero') return [{ type: 'evolve_hero', hero_id: value.heroId, rank: value.rank }];
  if (value.type === 'feedRations') return [{ type: 'feed_rations', hero_id: value.heroId, mode: value.mode, ...(value.size ? { size: value.size } : {}) }];
  if (value.type === 'buyAltar') return [{ type: 'altar_buy', day: value.day, refresh: value.refresh, offer: value.offer }];
  if (value.type === 'refreshAltar') return [{ type: 'altar_refresh', day: value.day, refresh: value.refresh }];
  if (value.type === 'rankSkill') return [{ type: 'skill_rank', hero_id: value.heroId, rank: value.rank }];
  if (value.type === 'claimQuest') return [{ type: 'claim_quest', id: value.id, day: value.day }];
  return [{ type: 'hero_release', hero_id: value.heroId }];
}

export const onlineAccountActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sync') }).strict(),
  z.object({ type: z.literal('sign-out') }).strict(),
  z.object({ type: z.literal('sign-in'), email: z.string(), password: z.string() }).strict(),
  z.object({ type: z.literal('sign-up'), email: z.string(), password: z.string() }).strict(),
  z.object({ type: z.literal('google') }).strict(),
  z.object({ type: z.literal('google-finish') }).strict(),
  z.object({ type: z.literal('resolve'), choice: z.enum(['device', 'cloud']) }).strict(),
  z.object({ type: z.literal('set-api'), url: z.string() }).strict(),
]);
export type OnlineAccountAction = z.infer<typeof onlineAccountActionSchema>;
