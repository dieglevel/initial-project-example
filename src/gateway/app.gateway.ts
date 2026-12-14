import { OnApplicationBootstrap, UseFilters } from "@nestjs/common";
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { WsExceptionFilter } from "./ws-exception.filter";

/**
 * Socket.IO on the same HTTP server/port as the REST API (path "/socket.io",
 * not under the "api" prefix) — a separate port is not reachable once deployed.
 */
@WebSocketGateway({
  cors: {
    credentials: true,
    origin: [
      "https://dieglevel.github.io",
      "http://localhost:5173",
      "http://localhost:5174",
    ],
  },
})
export class AppGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnApplicationBootstrap
{
  @WebSocketServer()
  server: Server;

  onApplicationBootstrap() {
    console.log(
      "WebSocket Gateway ready on the HTTP server (path /socket.io).",
    );
  }

  afterInit(server: Server) {
    console.log("WebSocket Gateway Initialized");
  }

  handleConnection(client: Socket) {
    console.log(client.id);
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
  }

  // Không cần đăng nhập. Sự kiện cần bảo vệ thì thêm @UseGuards(WsAuthGuard).
  @UseFilters(WsExceptionFilter)
  @SubscribeMessage("message")
  handleMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: any,
  ): string {
    console.log(`Received from ${client.id}:`, payload);
    this.server.emit("events", payload);
    return "Message received";
  }
}
