import { z } from "zod";

export const apiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  requestId: z.string().optional(),
});

export type ApiErrorInput = z.infer<typeof apiErrorSchema>;
