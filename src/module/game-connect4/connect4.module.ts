import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { C4PlayerEntity } from "./_entities/c4-player.entity";
import { C4RoomEntity } from "./_entities/c4-room.entity";
import { C4ChatMessageEntity } from "./_entities/c4-chat-message.entity";
import { Connect4PlayerService } from "./connect4-player.service";
import { Connect4RoomService } from "./connect4-room.service";
import { Connect4Gateway } from "./connect4.gateway";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      C4PlayerEntity,
      C4RoomEntity,
      C4ChatMessageEntity,
    ]),
  ],
  providers: [Connect4PlayerService, Connect4RoomService, Connect4Gateway],
})
export class Connect4Module {}
