import type { Board, CellPos, Disc } from "./connect4.logic";

export interface PlayerRef {
  id: string;
  name: string;
}

export interface LeaderboardEntry extends PlayerRef {
  rank: number;
  wins: number;
  losses: number;
  draws: number;
  /** % thắng trên tổng số ván */
  winRate: number;
}

export type RoomStatus = "waiting" | "playing" | "finished";
export type EndReason = "connect" | "draw" | "forfeit";

export interface SeatView extends PlayerRef {
  online: boolean;
  /** epoch ms: bị xử thua nếu chưa quay lại trước mốc này */
  forfeitAt: number | null;
}

/** Trạng thái phòng gửi cho mọi người trong phòng (người chơi + người xem). */
export interface RoomView {
  id: string;
  name: string;
  createdBy: string;
  status: RoomStatus;
  board: Board;
  turn: Disc;
  seats: { 1: SeatView | null; 2: SeatView | null };
  spectators: PlayerRef[];
  /** Kết quả ván gần nhất: quân thắng, 0 = hòa, null = chưa có */
  winner: Disc | 0 | null;
  endReason: EndReason | null;
  winCells: CellPos[];
  lastMove: { row: number; col: number } | null;
  moveCount: number;
}

export interface RoomSummary {
  id: string;
  name: string;
  status: RoomStatus;
  players: Array<PlayerRef | null>;
  spectatorCount: number;
  updatedAt: string;
}

export interface ChatMessageView {
  id: number;
  playerId: string;
  playerName: string;
  text: string;
  createdAt: string;
}

/** Lỗi nghiệp vụ: thông điệp được gửi nguyên văn cho client. */
export class Connect4Error extends Error {}
