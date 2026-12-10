import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { FinancialCycleEntity } from "./_entities/financial-cycle.entity";
import { FinancialCycleController } from "./financial-cycle.controller";
import { FinancialCycleService } from "./financial-cycle.service";

@Module({
  imports: [TypeOrmModule.forFeature([FinancialCycleEntity])],
  controllers: [FinancialCycleController],
  providers: [FinancialCycleService],
  exports: [FinancialCycleService],
})
export class FinancialCycleModule {}
