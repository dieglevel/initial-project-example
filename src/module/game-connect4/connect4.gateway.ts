import { Logger } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import type { Namespace, Socket } from "socket.io";
import { Connect4PlayerService } from "./connect4-player.service";
import { Connect4RoomService } from "./connect4-room.service";
import { Connect4Error, type PlayerRef } from "./connect4.types";

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

interface SocketData {
  player?: PlayerRef;
  roomId?: string;
}

const channel = (roomId: string) => `room:${roomId}`;

/** Lấy field từ payload một cách an toàn (payload do client gửi, không tin cậy). */
const field = (payload: unknown, key: string): unknown =>
  payload && typeof payload === "object"
    ? (payload as Record<string, unknown>)[key]
    : undefined;

/**
 * Game "4 Liên Tiếp" qua Socket.IO namespace /connect4 (chung cổng HTTP).
 * Không cần đăng nhập: mỗi người chơi có mã tự sinh + secret lưu ở client.
 *
 * Client → server (mọi sự kiện đều trả ack { ok, data | error }):
 *   hello {playerId?, secret?, name?} · player:rename {name}
 *   rooms:list · room:create {name} · room:join {roomId} · room:leave
 *   room:sit {seat: 1|2} · room:stand · game:start · game:move {col}
 *   chat:send {text} · leaderboard:get
 * Server → client:
 *   rooms:update · room:state · chat:message · leaderboard:update
 */
@WebSocketGateway({
  namespace: "/connect4",
  cors: {
    credentials: true,
    origin: [
      "https://dieglevel.github.io",
      "http://localhost:5173",
      "http://localhost:5174",
    ],
  },
})
export class Connect4Gateway implements OnGatewayInit, OnGatewayDisconnect {
  private readonly logger = new Logger(Connect4Gateway.name);

  @WebSocketServer()
  server: Namespace;

  constructor(
    private readonly playerService: Connect4PlayerService,
    private readonly roomService: Connect4RoomService,
  ) {}

  afterInit() {
    this.roomService.setNotifier({
      roomChanged: (roomId) => {
        const view = this.roomService.getView(roomId);
        if (view) this.server.to(channel(roomId)).emit("room:state", view);
        this.server.emit("rooms:update", this.roomService.listRooms());
      },
      leaderboardChanged: () => {
        this.playerService
          .leaderboard()
          .then(({ top }) => this.server.emit("leaderboard:update", top))
          .catch((error) => this.logger.error("leaderboard", error));
      },
    });
  }

  handleDisconnect(socket: Socket) {
    const { player, roomId } = this.data(socket);
    if (player && roomId) {
      this.roomService.leave(roomId, player.id, socket.id, false);
    }
  }

  // ---------------------------------------------------------------- player

  @SubscribeMessage("hello")
  hello(@ConnectedSocket() socket: Socket, @MessageBody() payload: unknown) {
    return this.run(async () => {
      const known = await this.playerService.authenticate(
        field(payload, "playerId"),
        field(payload, "secret"),
      );
      if (known) {
        this.data(socket).player = known;
        return { player: known, secret: null };
      }
      // Chưa có / sai mã → tạo người chơi mới
      const { player, secret } = await this.playerService.register(
        field(payload, "name"),
      );
      this.data(socket).player = player;
      return { player, secret };
    });
  }

  @SubscribeMessage("player:rename")
  rename(@ConnectedSocket() socket: Socket, @MessageBody() payload: unknown) {
    return this.run(async () => {
      const me = this.me(socket);
      const player = await this.playerService.rename(
        me.id,
        field(payload, "name"),
      );
      // Cập nhật mọi socket (tab) của người này
      for (const s of await this.server.fetchSockets()) {
        const data = s.data as SocketData;
        if (data.player?.id === player.id) data.player = player;
      }
      this.data(socket).player = player;
      this.roomService.renameMember(player);
      return player;
    });
  }

  @SubscribeMessage("leaderboard:get")
  leaderboard(@ConnectedSocket() socket: Socket) {
    return this.run(() =>
      this.playerService.leaderboard(this.data(socket).player?.id),
    );
  }

  // ----------------------------------------------------------------- rooms

  @SubscribeMessage("rooms:list")
  rooms() {
    return this.run(() => this.roomService.listRooms());
  }

  @SubscribeMessage("room:create")
  createRoom(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: unknown,
  ) {
    return this.run(async () => {
      const room = await this.roomService.createRoom(
        this.me(socket),
        field(payload, "name"),
      );
      this.server.emit("rooms:update", this.roomService.listRooms());
      return room;
    });
  }

  @SubscribeMessage("room:join")
  joinRoom(@ConnectedSocket() socket: Socket, @MessageBody() payload: unknown) {
    return this.run(async () => {
      const me = this.me(socket);
      const rawId = field(payload, "roomId");
      const roomId = typeof rawId === "string" ? rawId : "";
      const data = this.data(socket);
      if (data.roomId && data.roomId !== roomId.toUpperCase()) {
        this.leaveCurrent(socket);
      }
      const result = await this.roomService.join(roomId, me, socket.id);
      data.roomId = result.room.id;
      await socket.join(channel(result.room.id));
      return result;
    });
  }

  @SubscribeMessage("room:leave")
  leaveRoom(@ConnectedSocket() socket: Socket) {
    return this.run(() => {
      this.leaveCurrent(socket);
      return true;
    });
  }

  @SubscribeMessage("room:sit")
  sit(@ConnectedSocket() socket: Socket, @MessageBody() payload: unknown) {
    return this.run(() => {
      this.roomService.sit(
        this.currentRoom(socket),
        this.me(socket).id,
        field(payload, "seat"),
      );
      return true;
    });
  }

  @SubscribeMessage("room:stand")
  stand(@ConnectedSocket() socket: Socket) {
    return this.run(() => {
      this.roomService.stand(this.currentRoom(socket), this.me(socket).id);
      return true;
    });
  }

  // ------------------------------------------------------------------ game

  @SubscribeMessage("game:start")
  start(@ConnectedSocket() socket: Socket) {
    return this.run(() => {
      this.roomService.start(this.currentRoom(socket), this.me(socket).id);
      return true;
    });
  }

  @SubscribeMessage("game:move")
  move(@ConnectedSocket() socket: Socket, @MessageBody() payload: unknown) {
    return this.run(() => {
      this.roomService.move(
        this.currentRoom(socket),
        this.me(socket).id,
        field(payload, "col"),
      );
      return true;
    });
  }

  // ------------------------------------------------------------------ chat

  @SubscribeMessage("chat:send")
  chat(@ConnectedSocket() socket: Socket, @MessageBody() payload: unknown) {
    return this.run(async () => {
      const roomId = this.currentRoom(socket);
      const message = await this.roomService.chat(
        roomId,
        this.me(socket),
        field(payload, "text"),
      );
      this.server.to(channel(roomId)).emit("chat:message", message);
      return message;
    });
  }

  // --------------------------------------------------------------- helpers

  private data(socket: Socket): SocketData {
    if (!socket.data) socket.data = {};
    return socket.data as SocketData;
  }

  private me(socket: Socket): PlayerRef {
    const player = this.data(socket).player;
    if (!player) throw new Connect4Error("Chưa kết nối người chơi (hello)");
    return player;
  }

  private currentRoom(socket: Socket): string {
    const roomId = this.data(socket).roomId;
    if (!roomId) throw new Connect4Error("Bạn chưa vào phòng nào");
    return roomId;
  }

  private leaveCurrent(socket: Socket) {
    const data = this.data(socket);
    if (!data.roomId) return;
    const roomId = data.roomId;
    data.roomId = undefined;
    void socket.leave(channel(roomId));
    if (data.player) {
      this.roomService.leave(roomId, data.player.id, socket.id, true);
    }
  }

  private async run<T>(fn: () => T | Promise<T>): Promise<Ack<T>> {
    try {
      return { ok: true, data: await fn() };
    } catch (error) {
      if (error instanceof Connect4Error) {
        return { ok: false, error: error.message };
      }
      this.logger.error(error);
      return { ok: false, error: "Lỗi máy chủ, thử lại sau" };
    }
  }
}
