import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { C4RoomEntity } from "./c4-room.entity";

/** Tin nhắn chat, lưu theo phòng để vào lại phòng vẫn thấy lịch sử. */
@Entity("c4_chat_message")
@Index("IDX_c4_chat_message_room_id", ["roomId", "id"])
export class C4ChatMessageEntity {
  @PrimaryGeneratedColumn("identity")
  id: number;

  @Column({ type: "varchar", length: 12 })
  roomId: string;

  @ManyToOne(() => C4RoomEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "roomId" })
  room: C4RoomEntity;

  @Column({ type: "varchar", length: 12 })
  playerId: string;

  /** Tên lúc gửi (người chơi có thể đổi tên sau) */
  @Column({ type: "varchar", length: 32 })
  playerName: string;

  @Column({ type: "varchar", length: 500 })
  text: string;

  @CreateDateColumn()
  createdAt: Date;
}
