import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsInt } from "class-validator";
import { Type } from "class-transformer";

export class FinancialTransaction_Delete_Response {
  message: string;
  isDeleted: boolean;
}

export class FinancialTransaction_DeleteMany_Request {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @Type(() => Number)
  @IsInt({ each: true })
  ids: number[];
}

export class FinancialTransaction_DeleteMany_Response {
  deletedCount: number;
}
