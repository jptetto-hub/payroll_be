import type { Request } from "express";

export const getRequestedCompanySlug = (req: Request) => {
  const header = req.header("x-company-slug");
  const query = typeof req.query.company === "string" ? req.query.company : undefined;
  return (header || query || req.body?.companySlug || undefined)?.trim().toLowerCase() || null;
};
