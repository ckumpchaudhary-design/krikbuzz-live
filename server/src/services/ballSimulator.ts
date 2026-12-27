import { EventEmitter } from 'node:events';
import { IBall } from '../models/Ball';
import { IMatch } from '../models/Match';
import { formatLegalBallsToOvers } from '../utils/runRate';
import {
  applyDelivery,
  createInitialDemoMatch,
  DEMO_MATCH_ID,
  DeliveryOutcome,
  pickRandomDelivery,
} from './scoringEngine';
import { AiCommentaryService } from './aiCommentaryService';
import { PredictionService } from './predictionService';
import { mongoSimulatorRepository, SimulatorRepository } from './simulatorRepository';

export const DEFAULT_SIMULATOR_INTERVAL_MS = 3000;
const COMPLETED_PAUSE_TICKS = 2;

export interface SimulatorStatus {
  running: boolean;
  matchId: string;
  intervalMs: number;
  lastSeq: number;
  innings: number;
  status: string;
  cycleNumber: number;
  overs: string;
  runs: number;
  wickets: number;
}

export interface SimulatorStepResult {
  action: 'ball' | 'archived_and_restarted' | 'paused_post_match' | 'skipped';
  match: IMatch;
  ball?: IBall;
  inningsTransitioned?: boolean;
  matchCompleted?: boolean;
  archivedMatchId?: string;
}

export interface BallSimulatorOptions {
  repository?: SimulatorRepository;
  tickIntervalMs?: number;
  completedPauseTicks?: number;
  deliveryPicker?: (batter: string, bowler: string) => DeliveryOutcome;
  predictionService?: PredictionService;
  aiCommentaryService?: AiCommentaryService;
}

/**
 * Automatic T20 cricket ball simulator for the permanent `demo` match.
 *
 * Designed as an EventEmitter so WebSocket layers subscribe directly to `'ball'`,
 * `'matchUpdated'`, `'matchCompleted'`, `'predictionsLocked'`, and `'leaderboardUpdated'`.
 */
export class BallSimulatorService extends EventEmitter {
  private readonly repository: SimulatorRepository;
  private readonly tickIntervalMs: number;
  private readonly completedPauseTicks: number;
  private readonly deliveryPicker: (batter: string, bowler: string) => DeliveryOutcome;
  private predictionService: PredictionService | null;
  private aiCommentaryService: AiCommentaryService | null;

  private timer: NodeJS.Timeout | null = null;
  private startingPromise: Promise<SimulatorStatus> | null = null;
  private stepping = false;
  private postMatchTicksWaited = 0;
  private lastKnownMatch: IMatch | null = null;

  constructor(options: BallSimulatorOptions = {}) {
    super();
    this.repository = options.repository ?? mongoSimulatorRepository;
    this.tickIntervalMs = Math.max(50, options.tickIntervalMs ?? DEFAULT_SIMULATOR_INTERVAL_MS);
    this.completedPauseTicks = Math.max(0, options.completedPauseTicks ?? COMPLETED_PAUSE_TICKS);
    this.deliveryPicker =
      options.deliveryPicker ?? ((batter, bowler) => pickRandomDelivery(batter, bowler));
    this.predictionService = options.predictionService ?? null;
    this.aiCommentaryService = options.aiCommentaryService ?? null;
  }

  setPredictionService(service: PredictionService): void {
    this.predictionService = service;
  }

  setAiCommentaryService(service: AiCommentaryService): void {
    this.aiCommentaryService = service;
  }

  /**
   * Loads the existing `demo` match without resetting progress, or creates a fresh
   * India vs Australia T20 match if none exists yet.
   * Also syncs `lastSeq` from the persisted Ball collection to guarantee monotonic
   * sequence numbers across server restarts.
   */
  async ensureDemoMatch(): Promise<IMatch> {
    let existing = await this.repository.getMatch(DEMO_MATCH_ID);
    if (!existing) {
      existing = await this.repository.createMatch(createInitialDemoMatch(1));
      this.lastKnownMatch = existing;
      this.emit('matchUpdated', this.toFormattedMatch(existing));
      return existing;
    }

    const persistedMaxSeq = await this.repository.getMaxSeq(DEMO_MATCH_ID);
    const safeLastSeq = Math.max(existing.lastSeq ?? 0, persistedMaxSeq);

    if (safeLastSeq !== (existing.lastSeq ?? 0)) {
      existing = {
        ...existing,
        lastSeq: safeLastSeq,
      };
    }

    this.lastKnownMatch = existing;
    return existing;
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  getStatus(): SimulatorStatus {
    const match = this.lastKnownMatch;
    return {
      running: this.isRunning(),
      matchId: DEMO_MATCH_ID,
      intervalMs: this.tickIntervalMs,
      lastSeq: match?.lastSeq ?? 0,
      innings: match?.innings ?? 0,
      status: match?.status ?? 'upcoming',
      cycleNumber: match?.cycleNumber ?? 1,
      overs: formatLegalBallsToOvers(match?.legalBalls ?? 0),
      runs: match?.runs ?? 0,
      wickets: match?.wickets ?? 0,
    };
  }

  /**
   * Starts the single background simulation loop. Calling start() while already
   * running or starting is a safe no-op that never spawns duplicate timers.
   */
  async start(): Promise<SimulatorStatus> {
    if (this.timer !== null) {
      return this.getStatus();
    }

    if (this.startingPromise !== null) {
      return this.startingPromise;
    }

    this.startingPromise = (async () => {
      try {
        await this.ensureDemoMatch();

        if (this.timer !== null) {
          return this.getStatus();
        }

        this.timer = setInterval(() => {
          void this.stepOnce().catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[simulator] Error during simulation tick: ${message}`);
          });
        }, this.tickIntervalMs);

        // Do not prevent graceful Node.js process exit if shutdown is requested
        if (typeof this.timer.unref === 'function') {
          this.timer.unref();
        }

        console.log(
          `[simulator] Started demo match simulator (${DEMO_MATCH_ID}, interval=${this.tickIntervalMs}ms).`
        );

        return this.getStatus();
      } finally {
        this.startingPromise = null;
      }
    })();

    return this.startingPromise;
  }

  stop(): SimulatorStatus {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
      console.log(`[simulator] Stopped demo match simulator (${DEMO_MATCH_ID}).`);
    }
    return this.getStatus();
  }

  /**
   * Advances the demo match by a single simulation step.
   * Guarded by an in-flight flag so overlapping ticks never corrupt sequence numbers.
   */
  async stepOnce(): Promise<SimulatorStepResult> {
    if (this.stepping) {
      const current = this.lastKnownMatch ?? (await this.ensureDemoMatch());
      return { action: 'skipped', match: current };
    }

    this.stepping = true;
    try {
      const current = await this.ensureDemoMatch();

      if (current.status === 'completed') {
        if (this.postMatchTicksWaited < this.completedPauseTicks) {
          this.postMatchTicksWaited += 1;
          return { action: 'paused_post_match', match: current };
        }

        const restarted = await this.archiveAndStartNextCycle(current);
        return {
          action: 'archived_and_restarted',
          match: restarted.newMatch,
          archivedMatchId: restarted.archivedMatchId,
        };
      }

      this.postMatchTicksWaited = 0;

      const batter = current.striker || 'Batter 1';
      const bowler = current.currentBowler || 'Bowler 1';
      const outcome = this.deliveryPicker(batter, bowler);
      const transition = applyDelivery(current, outcome);

      const saved = await this.repository.saveMatchAndBall(
        transition.updatedMatch,
        transition.ball
      );

      this.lastKnownMatch = saved.match;

      const formattedMatch = this.toFormattedMatch(saved.match);
      this.emit('ball', { matchId: saved.match.matchId, ball: saved.ball, match: formattedMatch });
      this.emit('matchUpdated', formattedMatch);

      // Generate AI commentary asynchronously — never delay or block live scoreboard updates
      if (this.aiCommentaryService) {
        const aiSvc = this.aiCommentaryService;
        void aiSvc.generateAndBroadcastBallCommentary(saved.ball).catch((err: unknown) => {
          console.warn(
            `[simulator] Async AI commentary error: ${err instanceof Error ? err.message : String(err)}`
          );
        });

        if (transition.inningsTransitioned || transition.matchCompleted) {
          const completedInnings = saved.ball.innings;
          void aiSvc
            .generateAndBroadcastInningsSummary(saved.match, completedInnings)
            .catch((err: unknown) => {
              console.warn(
                `[simulator] Async innings summary error: ${err instanceof Error ? err.message : String(err)}`
              );
            });
        }
      }

      if (this.predictionService) {
        const oneIndexedOver = saved.ball.over + 1;
        // Auto-lock predictions as soon as the first delivery of this over begins
        try {
          const lockedCount = await this.predictionService.lockOverPredictions(
            saved.ball.matchId,
            saved.ball.innings,
            oneIndexedOver
          );
          if (lockedCount > 0 || saved.ball.ball === 1) {
            this.emit('predictionsLocked', {
              matchId: saved.ball.matchId,
              innings: saved.ball.innings,
              over: oneIndexedOver,
              lockedCount,
            });
          }
        } catch (err) {
          console.warn(
            `[simulator] Failed to lock predictions: ${err instanceof Error ? err.message : String(err)}`
          );
        }

        // Score predictions exactly once when an over completes (or innings/match finishes)
        const completedOver =
          transition.inningsTransitioned ||
          transition.matchCompleted ||
          (saved.ball.isLegal &&
            saved.match.legalBalls > 0 &&
            saved.match.legalBalls % 6 === 0);

        if (completedOver) {
          try {
            const scored = await this.predictionService.scoreCompletedOver(
              saved.ball.matchId,
              saved.ball.innings,
              oneIndexedOver
            );
            this.emit('leaderboardUpdated', scored);
          } catch (err) {
            console.warn(
              `[simulator] Failed to score over predictions: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
      }

      if (transition.matchCompleted) {
        this.emit('matchCompleted', formattedMatch);
      }

      return {
        action: 'ball',
        match: saved.match,
        ball: saved.ball,
        inningsTransitioned: transition.inningsTransitioned,
        matchCompleted: transition.matchCompleted,
      };
    } finally {
      this.stepping = false;
    }
  }

  /**
   * Archives the current demo match (preserving all historical ball records)
   * and initializes the next demo match cycle.
   */
  async restartDemo(): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const current = await this.ensureDemoMatch();
    return this.archiveAndStartNextCycle(current);
  }

  private async archiveAndStartNextCycle(
    current: IMatch
  ): Promise<{ archivedMatchId: string; newMatch: IMatch }> {
    const nextCycle = (current.cycleNumber ?? 1) + 1;
    const freshMatch = createInitialDemoMatch(nextCycle);
    const archived = await this.repository.archiveAndCreateDemoMatch(current, freshMatch);

    this.postMatchTicksWaited = 0;
    this.lastKnownMatch = archived.newMatch;

    this.emit('matchUpdated', this.toFormattedMatch(archived.newMatch));

    console.log(
      `[simulator] Archived completed match as "${archived.archivedMatchId}" and started demo cycle #${nextCycle}.`
    );

    return archived;
  }

  private toFormattedMatch(match: IMatch): IMatch & { overs: string } {
    return {
      ...match,
      overs: formatLegalBallsToOvers(match.legalBalls),
    };
  }
}

export const ballSimulator = new BallSimulatorService();
