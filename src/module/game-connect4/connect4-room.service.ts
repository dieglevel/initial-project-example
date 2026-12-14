import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomInt } from "crypto";
import { MoreThan, Repository } from "typeorm";
import { C4RoomEntity } from "./_entities/c4-room.entity";
import { C4ChatMessageEntity } from "./_entities/c4-chat-message.entity";
import {
  createBoard,
  dropDisc,
  findWin,
  isBoardFull,
  otherDisc,
  type Board,
  type CellPos,
  type Disc,
} from "./connect4.logic";
import { Connect4PlayerService } from "./connect4-player.service";
import {
  Connect4Error,
  type ChatMessageView,
  type EndReason,
  type PlayerRef,
  type RoomStatus,
  type RoomSummary,
  type RoomView,
  type SeatView,
} from "./connect4.types";

const ROOM_ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Rời mạng giữa ván: chờ quay lại trong khoảng này rồi mới xử thua */
export const FORFEIT_GRACE_MS = 30_000;
const CHAT_HISTORY = 100;
const CHAT_MIN_INTERVAL_MS = 400;
const ROOM_LIST_LIMIT = 50;
const ROOM_ACTIVE_DAYS = 7;

interface Member extends PlayerRef {
  sockets: Set<string>;
}

interface RoomState {
  id: string;
  name: string;
  createdBy: string;
  updatedAt: Date;
  status: RoomStatus;
  board: Board;
  turn: Disc;
  /** Ai đi trước ở ván gần nhất — ván sau đổi lượt */
  firstTurn: Disc | null;
  seats: { 1: string | null; 2: string | null };
  winner: Disc | 0 | null;
  endReason: EndReason | null;
  winCells: CellPos[];
  lastMove: { row: number; col: number } | null;
  moveCount: number;
  members: Map<string, Member>;
  forfeitAt: Map<string, number>;
  forfeitTimers: Map<string, NodeJS.Timeout>;
}

export interface Connect4Notifier {
  roomChanged(roomId: string): void;
  leaderboardChanged(): void;
}

/**
 * Phòng và ván đấu sống trong bộ nhớ (một instance server); phòng và chat
 * được lưu DB để danh sách phòng / lịch sử chat còn sau khi vào lại.
 */
@Injectable()
export class Connect4RoomService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(Connect4RoomService.name);
  private readonly rooms = new Map<string, RoomState>();
  private readonly lastChatAt = new Map<string, number>();
  private notifier: Connect4Notifier | null = null;

  constructor(
    @InjectRepository(C4RoomEntity)
    private readonly roomRepository: Repository<C4RoomEntity>,
    @InjectRepository(C4ChatMessageEntity)
    private readonly chatRepository: Repository<C4ChatMessageEntity>,
    private readonly playerService: Connect4PlayerService,
  ) {}

  async onModuleInit() {
    const since = new Date(Date.now() - ROOM_ACTIVE_DAYS * 86_400_000);
    const rows = await this.roomRepository.find({
      where: { updatedAt: MoreThan(since) },
      order: { updatedAt: "DESC" },
      take: ROOM_LIST_LIMIT,
    });
    rows.forEach((row) => this.rooms.set(row.id, this.newState(row)));
  }

  onModuleDestroy() {
    for (const room of this.rooms.values()) {
      room.forfeitTimers.forEach((timer) => clearTimeout(timer));
    }
  }

  setNotifier(notifier: Connect4Notifier) {
    this.notifier = notifier;
  }

  // ------------------------------------------------------------------ rooms

  listRooms(): RoomSummary[] {
    return [...this.rooms.values()]
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, ROOM_LIST_LIMIT)
      .map((room) => ({
        id: room.id,
        name: room.name,
        status: room.status,
        players: ([1, 2] as const).map((disc) => {
          const member = this.seatMember(room, disc);
          return member ? { id: member.id, name: member.name } : null;
        }),
        spectatorCount: this.spectators(room).length,
        updatedAt: room.updatedAt.toISOString(),
      }));
  }

  async createRoom(player: PlayerRef, name: unknown): Promise<RoomSummary> {
    const clean =
      typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
    let id = "";
    do {
      id = Array.from(
        { length: 6 },
        () => ROOM_ID_ALPHABET[randomInt(ROOM_ID_ALPHABET.length)],
      ).join("");
    } while (
      this.rooms.has(id) ||
      (await this.roomRepository.existsBy({ id }))
    );

    const row = await this.roomRepository.save(
      this.roomRepository.create({
        id,
        name: (clean || `Phòng của ${player.name}`).slice(0, 40),
        createdBy: player.id,
      }),
    );
    this.rooms.set(row.id, this.newState(row));
    return this.listRooms().find((room) => room.id === row.id);
  }

  async join(
    roomId: string,
    player: PlayerRef,
    socketId: string,
  ): Promise<{ room: RoomView; chat: ChatMessageView[] }> {
    const room = await this.getRoom(roomId);
    const member = room.members.get(player.id) ?? {
      ...player,
      sockets: new Set<string>(),
    };
    member.name = player.name;
    member.sockets.add(socketId);
    room.members.set(player.id, member);
    this.cancelForfeit(room, player.id); // quay lại kịp trước khi bị xử thua

    const chat = await this.chatRepository.find({
      where: { roomId: room.id },
      order: { id: "DESC" },
      take: CHAT_HISTORY,
    });
    this.notify(room.id);
    return {
      room: this.toView(room),
      chat: chat.reverse().map((m) => this.toChatView(m)),
    };
  }

  /**
   * Một socket rời phòng. `explicit` = người chơi bấm rời (xử thua ngay nếu
   * đang ngồi giữa ván); ngược lại là mất kết nối (cho thời gian quay lại).
   */
  leave(roomId: string, playerId: string, socketId: string, explicit: boolean) {
    const room = this.rooms.get(roomId);
    const member = room?.members.get(playerId);
    if (!room || !member) return;

    member.sockets.delete(socketId);
    if (member.sockets.size > 0) return; // còn tab khác của người này trong phòng

    const disc = this.seatOf(room, playerId);
    if (disc && room.status === "playing") {
      if (explicit) {
        this.forfeit(room, disc);
      } else {
        this.scheduleForfeit(room, playerId, disc);
        this.notify(room.id);
        return; // giữ ghế trong thời gian chờ
      }
    }
    if (disc) this.freeSeat(room, disc);
    room.members.delete(playerId);
    this.notify(room.id);
  }

  sit(roomId: string, playerId: string, seat: unknown) {
    const room = this.mustGetRoom(roomId);
    if (seat !== 1 && seat !== 2) throw new Connect4Error("Ghế không hợp lệ");
    if (!room.members.has(playerId)) {
      throw new Connect4Error("Bạn chưa ở trong phòng");
    }
    if (room.status === "playing") {
      throw new Connect4Error("Ván đang diễn ra, chờ ván sau nhé");
    }
    if (room.seats[seat]) throw new Connect4Error("Ghế đã có người");

    const current = this.seatOf(room, playerId);
    if (current) room.seats[current] = null;
    room.seats[seat] = playerId;

    // Đủ 2 người và chưa có ván → tự bắt đầu
    if (room.seats[1] && room.seats[2] && room.status === "waiting") {
      this.startGame(room);
    }
    this.notify(room.id);
  }

  stand(roomId: string, playerId: string) {
    const room = this.mustGetRoom(roomId);
    const disc = this.seatOf(room, playerId);
    if (!disc) return;
    if (room.status === "playing") this.forfeit(room, disc);
    this.freeSeat(room, disc);
    this.notify(room.id);
  }

  /** Ván mới (sau khi ván trước kết thúc) — người đi trước được đổi lượt. */
  start(roomId: string, playerId: string) {
    const room = this.mustGetRoom(roomId);
    if (!this.seatOf(room, playerId)) {
      throw new Connect4Error("Chỉ người đang ngồi mới bắt đầu được");
    }
    if (room.status === "playing") throw new Connect4Error("Ván đang diễn ra");
    if (!room.seats[1] || !room.seats[2]) {
      throw new Connect4Error("Cần đủ 2 người chơi");
    }
    this.startGame(room);
    this.notify(room.id);
  }

  move(roomId: string, playerId: string, col: unknown) {
    const room = this.mustGetRoom(roomId);
    if (room.status !== "playing") throw new Connect4Error("Ván chưa bắt đầu");
    const disc = this.seatOf(room, playerId);
    if (!disc) throw new Connect4Error("Bạn đang xem, không thể đi");
    if (disc !== room.turn) throw new Connect4Error("Chưa tới lượt bạn");

    const result = dropDisc(room.board, Number(col), disc);
    if (!result) throw new Connect4Error("Cột đã đầy hoặc không hợp lệ");

    const column = Number(col);
    room.board = result.board;
    room.lastMove = { row: result.row, col: column };
    room.moveCount += 1;

    const line = findWin(room.board, result.row, column);
    if (line) {
      room.winCells = line;
      this.finish(room, disc, "connect");
    } else if (isBoardFull(room.board)) {
      this.finish(room, 0, "draw");
    } else {
      room.turn = otherDisc(disc);
    }
    this.notify(room.id);
  }

  async chat(
    roomId: string,
    player: PlayerRef,
    text: unknown,
  ): Promise<ChatMessageView> {
    const room = this.mustGetRoom(roomId);
    if (!room.members.has(player.id)) {
      throw new Connect4Error("Bạn chưa ở trong phòng");
    }
    const clean = typeof text === "string" ? text.trim().slice(0, 500) : "";
    if (!clean) throw new Connect4Error("Tin nhắn trống");

    const now = Date.now();
    if (now - (this.lastChatAt.get(player.id) ?? 0) < CHAT_MIN_INTERVAL_MS) {
      throw new Connect4Error("Gửi chậm lại một chút");
    }
    this.lastChatAt.set(player.id, now);

    const saved = await this.chatRepository.save(
      this.chatRepository.create({
        roomId: room.id,
        playerId: player.id,
        playerName: player.name,
        text: clean,
      }),
    );
    this.touch(room);
    return this.toChatView(saved);
  }

  /** Đổi tên → cập nhật trong mọi phòng người đó đang ở. */
  renameMember(player: PlayerRef) {
    for (const room of this.rooms.values()) {
      const member = room.members.get(player.id);
      if (member) {
        member.name = player.name;
        this.notify(room.id);
      }
    }
  }

  getView(roomId: string): RoomView | null {
    const room = this.rooms.get(roomId);
    return room ? this.toView(room) : null;
  }

  // ---------------------------------------------------------------- helpers

  private newState(row: C4RoomEntity): RoomState {
    return {
      id: row.id,
      name: row.name,
      createdBy: row.createdBy,
      updatedAt: row.updatedAt,
      status: "waiting",
      board: createBoard(),
      turn: 1,
      firstTurn: null,
      seats: { 1: null, 2: null },
      winner: null,
      endReason: null,
      winCells: [],
      lastMove: null,
      moveCount: 0,
      members: new Map(),
      forfeitAt: new Map(),
      forfeitTimers: new Map(),
    };
  }

  private async getRoom(roomId: string): Promise<RoomState> {
    const id = typeof roomId === "string" ? roomId.trim().toUpperCase() : "";
    const cached = this.rooms.get(id);
    if (cached) return cached;
    // Phòng cũ (ngoài danh sách 7 ngày) vẫn vào được bằng mã
    const row = id ? await this.roomRepository.findOneBy({ id }) : null;
    if (!row) throw new Connect4Error("Không tìm thấy phòng");
    const state = this.newState(row);
    this.rooms.set(id, state);
    return state;
  }

  private mustGetRoom(roomId: string): RoomState {
    const room = this.rooms.get(roomId);
    if (!room) throw new Connect4Error("Không tìm thấy phòng");
    return room;
  }

  private seatOf(room: RoomState, playerId: string): Disc | null {
    if (room.seats[1] === playerId) return 1;
    if (room.seats[2] === playerId) return 2;
    return null;
  }

  private seatMember(room: RoomState, disc: Disc): Member | null {
    const id = room.seats[disc];
    return id ? (room.members.get(id) ?? null) : null;
  }

  private spectators(room: RoomState): PlayerRef[] {
    return [...room.members.values()]
      .filter((m) => m.sockets.size > 0 && !this.seatOf(room, m.id))
      .map(({ id, name }) => ({ id, name }));
  }

  private startGame(room: RoomState) {
    const first: Disc = room.firstTurn ? otherDisc(room.firstTurn) : 1;
    room.firstTurn = first;
    room.turn = first;
    room.status = "playing";
    room.board = createBoard();
    room.winner = null;
    room.endReason = null;
    room.winCells = [];
    room.lastMove = null;
    room.moveCount = 0;
    this.touch(room);
  }

  private freeSeat(room: RoomState, disc: Disc) {
    const playerId = room.seats[disc];
    if (playerId) this.cancelForfeit(room, playerId);
    room.seats[disc] = null;
    if (room.status === "finished") room.status = "waiting";
  }

  private forfeit(room: RoomState, loser: Disc) {
    room.winCells = [];
    this.finish(room, otherDisc(loser), "forfeit");
  }

  private finish(room: RoomState, winner: Disc | 0, reason: EndReason) {
    room.status = "finished";
    room.winner = winner;
    room.endReason = reason;
    this.touch(room);

    const a = room.seats[1];
    const b = room.seats[2];
    if (!a || !b) return;
    const record =
      winner === 0
        ? this.playerService.recordDraw(a, b)
        : this.playerService.recordWin(
            winner === 1 ? a : b,
            winner === 1 ? b : a,
          );
    record
      .then(() => this.notifier?.leaderboardChanged())
      .catch((error) => this.logger.error("Failed to record result", error));
  }

  private scheduleForfeit(room: RoomState, playerId: string, disc: Disc) {
    this.cancelForfeit(room, playerId);
    room.forfeitAt.set(playerId, Date.now() + FORFEIT_GRACE_MS);
    const timer = setTimeout(() => {
      room.forfeitTimers.delete(playerId);
      room.forfeitAt.delete(playerId);
      const member = room.members.get(playerId);
      if (member && member.sockets.size > 0) return; // đã quay lại
      if (room.status === "playing" && room.seats[disc] === playerId) {
        this.forfeit(room, disc);
      }
      if (room.seats[disc] === playerId) this.freeSeat(room, disc);
      room.members.delete(playerId);
      this.notify(room.id);
    }, FORFEIT_GRACE_MS);
    room.forfeitTimers.set(playerId, timer);
  }

  private cancelForfeit(room: RoomState, playerId: string) {
    const timer = room.forfeitTimers.get(playerId);
    if (timer) clearTimeout(timer);
    room.forfeitTimers.delete(playerId);
    room.forfeitAt.delete(playerId);
  }

  /** Cập nhật mốc hoạt động (sắp xếp danh sách phòng), không chặn luồng chính. */
  private touch(room: RoomState) {
    room.updatedAt = new Date();
    this.roomRepository
      .update({ id: room.id }, { updatedAt: room.updatedAt })
      .catch((error) => this.logger.error("Failed to touch room", error));
  }

  private notify(roomId: string) {
    this.notifier?.roomChanged(roomId);
  }

  private toView(room: RoomState): RoomView {
    const seat = (disc: Disc): SeatView | null => {
      const id = room.seats[disc];
      if (!id) return null;
      const member = room.members.get(id);
      return {
        id,
        name: member?.name ?? id,
        online: !!member && member.sockets.size > 0,
        forfeitAt: room.forfeitAt.get(id) ?? null,
      };
    };
    return {
      id: room.id,
      name: room.name,
      createdBy: room.createdBy,
      status: room.status,
      board: room.board,
      turn: room.turn,
      seats: { 1: seat(1), 2: seat(2) },
      spectators: this.spectators(room),
      winner: room.winner,
      endReason: room.endReason,
      winCells: room.winCells,
      lastMove: room.lastMove,
      moveCount: room.moveCount,
    };
  }

  private toChatView(message: C4ChatMessageEntity): ChatMessageView {
    return {
      id: message.id,
      playerId: message.playerId,
      playerName: message.playerName,
      text: message.text,
      createdAt: message.createdAt.toISOString(),
    };
  }
}
