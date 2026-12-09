import { ClientMessage, RoomPhase, SummonerSpellId } from '@zoonexus/shared';

export interface MatchBootstrapPlayer {
  id: string;
  name: string;
  team: 'blue' | 'red';
  championId: string;
  summonerSpells?: { D: SummonerSpellId; F: SummonerSpellId };
  sessionToken: string;
}

export type ShutdownReason = 'empty_timeout' | 'post_game_complete' | 'orchestrator_shutdown';

export type ParentToWorkerMessage =
  | { type: 'init_match'; roomId: string; roomName: string; players: MatchBootstrapPlayer[] }
  | { type: 'player_message'; playerId: string; message: ClientMessage }
  | { type: 'player_disconnected'; playerId: string }
  | { type: 'player_reconnected'; playerId: string }
  | { type: 'shutdown'; reason: ShutdownReason };

export type WorkerToParentMessage =
  | { type: 'match_ready' }
  | { type: 'send_player'; playerId: string; payload: string }
  | { type: 'broadcast_team'; team: 'blue' | 'red'; payload: string }
  | { type: 'perf_metrics'; serverTickMs: number; tickRateHz: number }
  | { type: 'phase_changed'; phase: RoomPhase }
  | { type: 'match_finished' }
  | { type: 'fatal_error'; message: string };

export function isIpcEnvelope(value: unknown): value is { type: string } {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

export function isParentToWorkerMessage(value: unknown): value is ParentToWorkerMessage {
  if (!isIpcEnvelope(value)) return false;
  return (
    value.type === 'init_match' ||
    value.type === 'player_message' ||
    value.type === 'player_disconnected' ||
    value.type === 'player_reconnected' ||
    value.type === 'shutdown'
  );
}

export function isWorkerToParentMessage(value: unknown): value is WorkerToParentMessage {
  if (!isIpcEnvelope(value)) return false;
  return (
    value.type === 'match_ready' ||
    value.type === 'send_player' ||
    value.type === 'broadcast_team' ||
    value.type === 'perf_metrics' ||
    value.type === 'phase_changed' ||
    value.type === 'match_finished' ||
    value.type === 'fatal_error'
  );
}
