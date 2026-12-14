import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { createHash, randomBytes, randomInt } from "crypto";
import { Repository } from "typeorm";
import { C4PlayerEntity } from "./_entities/c4-player.entity";
import {
  Connect4Error,
  type LeaderboardEntry,
  type PlayerRef,
} from "./connect4.types";

// Không có 0/O, 1/I/L để dễ đọc và gõ lại
const ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const ID_LENGTH = 8;
const LEADERBOARD_SIZE = 20;

const hashSecret = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");

export const sanitizeName = (value: unknown, fallback: string) => {
  const name =
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return (name || fallback).slice(0, 24);
};

@Injectable()
export class Connect4PlayerService {
  constructor(
    @InjectRepository(C4PlayerEntity)
    private readonly playerRepository: Repository<C4PlayerEntity>,
  ) {}

  /** Tạo người chơi mới với mã tự sinh; secret chỉ trả về đúng một lần. */
  async register(
    name?: unknown,
  ): Promise<{ player: PlayerRef; secret: string }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = Array.from(
        { length: ID_LENGTH },
        () => ID_ALPHABET[randomInt(ID_ALPHABET.length)],
      ).join("");
      if (await this.playerRepository.existsBy({ id })) continue;

      const secret = randomBytes(24).toString("base64url");
      const player = await this.playerRepository.save(
        this.playerRepository.create({
          id,
          name: sanitizeName(name, `Người chơi ${id.slice(0, 4)}`),
          secretHash: hashSecret(secret),
        }),
      );
      return { player: { id: player.id, name: player.name }, secret };
    }
    throw new Error("Could not generate a unique player id");
  }

  /** Mã + secret khớp → người chơi; sai hoặc không tồn tại → null. */
  async authenticate(id: unknown, secret: unknown): Promise<PlayerRef | null> {
    if (typeof id !== "string" || typeof secret !== "string") return null;
    const player = await this.playerRepository
      .createQueryBuilder("player")
      .addSelect("player.secretHash")
      .where("player.id = :id", { id })
      .getOne();
    if (!player || player.secretHash !== hashSecret(secret)) return null;
    return { id: player.id, name: player.name };
  }

  async rename(id: string, name: unknown): Promise<PlayerRef> {
    const clean = sanitizeName(name, "");
    if (!clean) throw new Connect4Error("Tên không được để trống");
    await this.playerRepository.update({ id }, { name: clean });
    return { id, name: clean };
  }

  async leaderboard(
    meId?: string,
  ): Promise<{ top: LeaderboardEntry[]; me: LeaderboardEntry | null }> {
    const rows = await this.playerRepository.find({
      order: { wins: "DESC", losses: "ASC", draws: "DESC", createdAt: "ASC" },
      take: LEADERBOARD_SIZE,
    });
    const top = rows.map((row, index) => this.toEntry(row, index + 1));

    let me = top.find((entry) => entry.id === meId) ?? null;
    if (!me && meId) {
      const row = await this.playerRepository.findOneBy({ id: meId });
      if (row) {
        const better = await this.playerRepository
          .createQueryBuilder("player")
          .where(
            "player.wins > :wins OR (player.wins = :wins AND player.losses < :losses)",
            { wins: row.wins, losses: row.losses },
          )
          .getCount();
        me = this.toEntry(row, better + 1);
      }
    }
    return { top, me };
  }

  async recordWin(winnerId: string, loserId: string): Promise<void> {
    await this.playerRepository.increment({ id: winnerId }, "wins", 1);
    await this.playerRepository.increment({ id: loserId }, "losses", 1);
  }

  async recordDraw(aId: string, bId: string): Promise<void> {
    await this.playerRepository.increment({ id: aId }, "draws", 1);
    await this.playerRepository.increment({ id: bId }, "draws", 1);
  }

  private toEntry(row: C4PlayerEntity, rank: number): LeaderboardEntry {
    const played = row.wins + row.losses + row.draws;
    return {
      rank,
      id: row.id,
      name: row.name,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      winRate: played ? Math.round((row.wins / played) * 100) : 0,
    };
  }
}
