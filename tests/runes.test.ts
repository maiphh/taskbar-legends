import { describe, expect, it } from 'vitest';
import { CONFIG, runeSetSchema } from '../src/config';
import { createState } from '../src/core/game';
import { cloneState, emptyRunes, type GameState, type Rune } from '../src/core/model';
import { addRune, activeRuneSets, autoEnhanceRune, clearRuneDrop, enhanceRune, equipRune, runeBonuses, runeDrawerItems, runeEnhanceCost, runeId, rollRune, runeMainValue, salvageRune, setRuneLocked, unequipAllRunes, useBestRunes } from '../src/core/runes';
import { heroStats } from '../src/core/economy';
import { displayPower } from '../src/core/power';
import { decodeSave, encodeSave } from '../src/core/save';
import { spawnParty } from '../src/core/combat';

const unlocked = (seed=1) => { const state = createState(seed); state.highestCleared=10; return state; };
const make = (state: GameState, slot: 1|2|3|4|5|6, set: Rune['set']='might', rarity: Rune['rarity']='rare'): Rune => ({ id:runeId(state.seed,state.nextRuneId++),set,slot,rarity,level:0,main:{ stat:slot===1?'atk':slot===3?'hp':slot===5?'def':'atkPct',value:slot===1?5:slot===3?30:slot===5?4:.02 },subs:[],locked:false,dropStage:10,spent:0 });

describe('rune rolls', () => {
  it('obeys fixed, speed, and crit slot tables and rarity sub counts', () => {
    const state=unlocked(); const seen=new Set<number>();
    for(let i=0;i<2500;i++) { const rune=rollRune(state,10); seen.add(rune.slot);
      if(rune.slot===1) expect(rune.main.stat).toBe('atk');
      if(rune.slot===3) expect(rune.main.stat).toBe('hp');
      if(rune.slot===5) expect(rune.main.stat).toBe('def');
      if(rune.main.stat==='spd') expect(rune.slot).toBe(2);
      if(rune.main.stat==='critChance'||rune.main.stat==='critDamage') expect([4,6]).toContain(rune.slot);
      expect(rune.subs).toHaveLength(CONFIG.runes.startingSubs[rune.rarity]);
      const stats=rune.subs.map(sub=>sub.stat); expect(new Set(stats).size).toBe(stats.length); expect(stats).not.toContain(rune.main.stat);
    }
    expect(seen.size).toBe(6);
  });
  it('uses only rune streams and repeats exactly from a seed', () => {
    const a=unlocked(17), b=unlocked(17), before={rng:a.rng,enhance:a.enhanceRng};
    for(let i=0;i<20;i++) { addRune(a,10); addRune(b,10); }
    expect(a.runes).toEqual(b.runes); expect(a.rng).toBe(before.rng); expect(a.enhanceRng).toBe(before.enhance);
  });
  it('drops after unlock, guarantees first clear, and uses the same deterministic offline farm rate', () => {
    const state=createState(5); clearRuneDrop(state,9,true); expect(state.runes).toHaveLength(0);
    state.highestCleared=10; clearRuneDrop(state,10,true); expect(state.runes).toHaveLength(CONFIG.runes.firstClearCount);
    const mirror=cloneState(state); for(let i=0;i<100;i++) {clearRuneDrop(state,10,false);clearRuneDrop(mirror,10,false);} expect(state.runes).toEqual(mirror.runes);
  });
});

describe('sets and equipment', () => {
  it.each([
    [['might','might','might','might','swift','swift'],['might:4','swift:2']],
    [['might','might','swift','swift','ward','ward'],['might:2','swift:2','ward:2']],
    [['might','might','might','might','might','might'],['might:6']],
    [['might','might','might','swift','swift','swift'],['might:3','swift:3']],
    [['might','might','might','might','might','ward'],['might:5','ward:1']],
  ] as const)('counts %j', (sets,expected) => {
    const state=unlocked(); const hero=state.roster[0]!;
    sets.forEach((set,index)=>{ const rune=make(state,(index+1) as Rune['slot'],set as Rune['set']);state.runes.push(rune);equipRune(state,hero.id,rune.id); });
    const counts=activeRuneSets(state,hero);
    expect(runeSetSchema.options.filter(set=>counts[set]).map(set=>`${set}:${counts[set]}`).sort()).toEqual([...expected].sort());
    const bonuses=runeBonuses(state,hero);
    if(counts.might>=4) expect(bonuses.atkPct).toBeCloseTo(CONFIG.runes.sets.might.two.atkPct!+CONFIG.runes.sets.might.four.atkPct!);
    else if(counts.might>=2) expect(bonuses.atkPct).toBeCloseTo(CONFIG.runes.sets.might.two.atkPct!);
  });
  it('moves a worn rune but Use best never strips another hero', () => {
    const state=unlocked(), [one,two]=state.roster; const a=make(state,1), b=make(state,1,'swift'); state.runes.push(a,b);
    equipRune(state,two!.id,a.id); useBestRunes(state,one!.id); expect(one!.runes?.[0]).toBe(b.id); expect(two!.runes?.[0]).toBe(a.id);
    equipRune(state,one!.id,a.id); expect(two!.runes?.[0]).toBeNull(); expect(one!.runes?.[0]).toBe(a.id);
    expect(unequipAllRunes(state,one!.id)).toBe(1); expect(one!.runes).toEqual(emptyRunes());
  });
  it('sorts and filters slot drawer candidates by rarity, level, projected Power and id', () => {
    const state=unlocked(),hero=state.roster[0]!;
    const low=make(state,1,'might','rare'),high=make(state,1,'might','rare'),epic=make(state,1,'swift','epic');
    high.main.value=low.main.value+5;state.runes.push(low,high,epic);
    expect(runeDrawerItems(state,hero,1).map(rune=>rune.id)).toEqual([epic.id,high.id,low.id]);
    expect(runeDrawerItems(state,hero,1,'might').map(rune=>rune.id)).toEqual([high.id,low.id]);
  });
  it('adds rune stats, set bonus, and utility to Power and a ward start shield', () => {
    const state=unlocked(), hero=state.roster[0]!, baseline=displayPower(state,hero), atk=heroStats(state,hero).atk;
    for(const slot of [1,2,3,4] as const) {const rune=make(state,slot,slot<=2?'might':'ward');state.runes.push(rune);equipRune(state,hero.id,rune.id);}
    expect(heroStats(state,hero).atk).toBeGreaterThan(atk); expect(displayPower(state,hero)).toBeGreaterThan(baseline);
    for(const slot of [5,6] as const) {const rune=make(state,slot,'ward');state.runes.push(rune);equipRune(state,hero.id,rune.id);}
    state.partyIds[0]=hero.id; spawnParty(state); expect(state.party[0]!.shield).toBeGreaterThan(0);
  });
  it('protects locked and worn runes on overflow and manual salvage', () => {
    const state=unlocked(); for(let i=0;i<CONFIG.runes.inventoryCap;i++) state.runes.push(make(state,((i%6)+1) as Rune['slot']));
    const worn=state.runes[0]!, locked=state.runes[1]!; equipRune(state,state.roster[0]!.id,worn.id);setRuneLocked(state,locked.id,true);
    expect(salvageRune(state,worn.id)).toBe(false);expect(salvageRune(state,locked.id)).toBe(false);
    const size=state.runes.length;addRune(state,10);expect(state.runes).toHaveLength(size);expect(state.runes.some(rune=>rune.id===worn.id)).toBe(true);expect(state.runes.some(rune=>rune.id===locked.id)).toBe(true);
  });
});

describe('enhancement and migration', () => {
  it('rolls milestones only on success and keeps failed levels while charging gold', () => {
    const state=unlocked(23), rune=make(state,1);state.runes.push(rune);state.gold=1_000_000;
    for(const target of [3,6,9,12]) { autoEnhanceRune(state,rune.id,target);expect(rune.level).toBe(target);expect(rune.subs).toHaveLength(target/3); }
    const prior=runeMainValue(rune); expect(prior).toBeGreaterThan(rune.main.value);
    let failures=0; while(rune.level<15) {const level=rune.level,gold=state.gold,cost=runeEnhanceCost(rune);const result=enhanceRune(state,rune.id)!;expect(gold-state.gold).toBe(cost);if(!result.success){failures++;expect(rune.level).toBe(level);} }
    expect(failures).toBeGreaterThan(0); expect(rune.subs.map(sub=>sub.rolls).reduce((a,b)=>a+b,0)).toBeGreaterThanOrEqual(4);
  });
  it('loads a v2 save with empty rune state and fresh streams', () => {
    const state=createState(45), encoded=encodeSave({state,savedAtMs:1000,remainderMs:0});
    const old={...encoded,format:'taskbar-legends-save-v2',state:{...encoded.state,version:2}} as Record<string,unknown>;
    const body=old.state as Record<string,unknown>;delete body.runes;delete body.nextRuneId;delete body.runeRng;delete body.runeEnhanceRng;
    body.roster=(body.roster as Record<string,unknown>[]).map(hero=>{const {runes:_runes,...rest}=hero;void _runes;return rest;});
    const restored=decodeSave(old).state;expect(restored.version).toBe(4);expect(restored.runes).toEqual([]);expect(restored.roster.every(hero=>hero.runes?.every(id=>id===null))).toBe(true);expect(restored.runeRng).toBeDefined();expect(restored.runeEnhanceRng).toBeDefined();
  });
});

describe('rune combat hooks', () => {
  const hold = (unit: GameState['party'][number]) => {unit.action={state:'idle'};unit.gauge=0;unit.cooldown=999999;unit.statuses=[{id:'petrification',sourceId:'hold',targetId:unit.id,stacks:1,magnitude:1,turnsLeft:9999}];};
  const equipSet = (state: GameState, heroId: string, set: Rune['set'], count: number) => {
    for(let slot=1;slot<=count;slot++) { const rune=make(state,slot as Rune['slot'],set);state.runes.push(rune);equipRune(state,heroId,rune.id); }
  };
  it('reduces incoming damage with Bastion and heals on Vigor own turns', async () => {
    const { partyCombatTick }=await import('../src/core/party-combat');
    const state=unlocked(100), hero=state.roster.find(value=>value.id===state.partyIds[0])!;
    equipSet(state,hero.id,'bastion',4);spawnParty(state);
    const target=state.party[0]!, enemy=state.enemies[0]!;
    state.party.forEach(hold);state.enemies.forEach(hold);
    target.def=0;target.hp=target.maxHp=1000;enemy.atk=100;enemy.critChance=0;enemy.x=target.x;
    enemy.statuses=[];enemy.action={state:'windup',kind:'attack',targetId:target.id,startTick:0,impactTick:1,abilityId:'grunt-basic'};
    state.tick=1;partyCombatTick(state);
    const hit=[...state.events].reverse().find(event=>event.data.type==='hit'&&event.data.targetId===target.id);
    expect(hit?.data.type==='hit' ? hit.data.damage : 0).toBeGreaterThan(0);
    expect(hit?.data.type==='hit' ? hit.data.damage : 100).toBeLessThan(100);

    const vigor=unlocked(101), owner=vigor.roster.find(value=>value.id===vigor.partyIds[0])!;
    equipSet(vigor,owner.id,'vigor',4);spawnParty(vigor);
    const unit=vigor.party[0]!;vigor.party.slice(1).forEach(hold);vigor.enemies=[];
    unit.hp=Math.floor(unit.maxHp/2);unit.gauge=10000;unit.cooldown=0;unit.statuses=[];
    const before=unit.hp;vigor.tick=1;partyCombatTick(vigor);expect(unit.hp).toBeGreaterThan(before);
    expect(vigor.events.some(event=>event.data.type==='heal'&&event.data.targetId===unit.id)).toBe(true);
  });
  it('returns damage as Leech lifesteal and scales received healing with Vigor', async () => {
    const { partyCombatTick }=await import('../src/core/party-combat');
    const state=unlocked(102), hero=state.roster.find(value=>value.id===state.partyIds[0])!;
    equipSet(state,hero.id,'leech',2);spawnParty(state);
    const unit=state.party[0]!, enemy=state.enemies[0]!;state.party.slice(1).forEach(hold);state.enemies.forEach(hold);
    unit.hp=Math.floor(unit.maxHp/2);unit.atk=1000;unit.x=enemy.x;unit.critChance=0;enemy.hp=enemy.maxHp=10000;enemy.def=0;
    unit.action={state:'windup',kind:'attack',targetId:enemy.id,startTick:0,impactTick:1,abilityId:'melee-cleave-strike'};
    const before=unit.hp;state.tick=1;partyCombatTick(state);expect(unit.hp).toBeGreaterThan(before);
    expect(state.events.some(event=>event.data.type==='heal'&&event.data.targetId===unit.id)).toBe(true);
    const vigor=unlocked(102), second=vigor.roster.find(value=>value.id===vigor.partyIds[0])!;
    equipSet(vigor,second.id,'leech',2);
    for(const slot of [3,4] as const) { const rune=make(vigor,slot,'vigor');vigor.runes.push(rune);equipRune(vigor,second.id,rune.id); }
    spawnParty(vigor);
    const carrier=vigor.party[0]!, foe=vigor.enemies[0]!;vigor.party.slice(1).forEach(hold);vigor.enemies.forEach(hold);
    carrier.hp=Math.floor(carrier.maxHp/2);carrier.atk=unit.atk;carrier.x=foe.x;carrier.critChance=0;foe.hp=foe.maxHp=10000;foe.def=0;
    carrier.action={state:'windup',kind:'attack',targetId:foe.id,startTick:0,impactTick:1,abilityId:'melee-cleave-strike'};
    vigor.tick=1;partyCombatTick(vigor);
    const healOf=(s:GameState,id:string)=>s.events.filter(event=>event.data.type==='heal'&&event.data.targetId===id).reduce((sum,event)=>sum+(event.data.type==='heal'?event.data.amount:0),0);
    expect(healOf(vigor,carrier.id)).toBeGreaterThan(healOf(state,unit.id));
  });
});
