import { CONFIG, stageConfig } from '../../src/config';
export const ONLINE = { minStageSeconds: (stage: number) => Math.max(3, Math.min(20, stageConfig(stage).waves.length * CONFIG.sim.waveGapSec + 3)), rewardTolerance: 1.25, maxCommands: 32, rateWindowMs: 60_000, maxPullsPerWindow: 30, maxEnhancesPerWindow: 60 };
