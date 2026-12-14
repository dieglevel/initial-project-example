import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity("c4_room")
export class C4RoomEntity {
  @PrimaryColumn({ type: "varchar", length: 12 })
  id: string;

  @Column({ type: "varchar", length: 48 })
  name: string;

  @Column({ type: "varchar", length: 12 })
  createdBy: string;

  @CreateDateColumn()
  createdAt: Date;

  /** Lần hoạt động gần nhất (chat / ván đấu) — dùng để sắp xếp danh sách phòng */
  @UpdateDateColumn()
  updatedAt: Date;
}
