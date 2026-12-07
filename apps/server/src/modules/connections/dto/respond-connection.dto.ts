import { IsIn } from "class-validator";

export class RespondConnectionDto {
  @IsIn(["accept", "decline"])
  action!: "accept" | "decline";
}
