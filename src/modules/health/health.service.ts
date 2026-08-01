import { Role } from "@prisma/client";
import { AppError } from "../../shared/utils/app-error";

export class HealthService {
  static assertAuthorized(actor: { role: Role }) {
    if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
      throw new AppError("Only company or vendor administrators can view system health", 403);
    }
  }
}
