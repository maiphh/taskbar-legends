import { minimumClearSeconds } from '../../src/online/state';
export const ONLINE = { minStageSeconds: minimumClearSeconds, rewardTolerance: 1.25, maxCommands: 32, rateWindowMs: 60_000, maxPullsPerWindow: 30, maxEnhancesPerWindow: 60 };
