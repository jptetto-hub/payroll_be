import { Role } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      rawBody?: Buffer;
      user: {
        id: string;
        employeeId: string;
        appUserId?: string | null;
        platformUserId?: string | null;
        supportSessionId?: string | null;
        supportSessionExpiresAt?: string | null;
        vendorName?: string | null;
        mfaVerified: boolean;
        phone: string;
        email?: string | null;
        role: Role;
        companySlug: string;
        accessScopes: Array<{
          scopeType: "COMPANY" | "BRANCH" | "DEPARTMENT" | "LOCATION" | "SELF";
          scopeId: string;
        }>;
      };
      authSession?: {
        id: string;
        token: string;
        source: "cookie" | "bearer";
      };
      platformAdmin?: {
        id: string;
        name: string;
        email: string | null;
        phone: string;
        role: "SUPER_ADMIN";
        isRoot: boolean;
        mfaEnabled: boolean;
        mfaVerified: boolean;
        status: "ACTIVE" | "INACTIVE";
      };
      platformSessionId?: string;
    }
  }
}

export {};
