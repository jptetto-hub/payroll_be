import { Role } from "@prisma/client";
import { AppError } from "../../shared/utils/app-error";

export class HealthService {
  static assertAuthorized(actor: { role: Role }) {
    if (actor.role !== Role.SUPER_ADMIN) {
      throw new AppError("Only SUPER_ADMIN can view detailed system health", 403);
    }
  }
}
