import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from "typeorm";

/** Người chơi ẩn danh: mã tự sinh + secret (chỉ lưu hash) thay cho đăng nhập. */
@Entity("c4_player")
export class C4PlayerEntity {
  @PrimaryColumn({ type: "varchar", length: 12 })
  id: string;

  @Column({ type: "varchar", length: 32 })
  name: string;

  /** sha256(secret) — secret chỉ trả về cho client lúc tạo */
  @Column({ type: "varchar", length: 64, select: false })
  secretHash: string;

  @Column({ type: "int", default: 0 })
  wins: number;

  @Column({ type: "int", default: 0 })
  losses: number;

  @Column({ type: "int", default: 0 })
  draws: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
