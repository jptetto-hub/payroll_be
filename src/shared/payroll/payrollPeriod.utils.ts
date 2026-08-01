import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);

export const getEffectivePayrollPeriod = ({
  periodStart,
  periodEnd,
  joiningDate,
  exitDate,
}: {
  periodStart: Date;
  periodEnd: Date;
  joiningDate: Date;
  exitDate?: Date | null;
}) => {
  const start = dayjs.utc(periodStart).startOf("day");
  const end = dayjs.utc(periodEnd).endOf("day");
  const joined = dayjs.utc(joiningDate).startOf("day");
  const exited = exitDate ? dayjs.utc(exitDate).endOf("day") : null;

  const effectiveStart = joined.isAfter(start, "day") ? joined : start;
  const effectiveEnd = exited && exited.isBefore(end, "day") ? exited : end;

  return {
    effectivePeriodStart: effectiveStart.toDate(),
    effectivePeriodEnd: effectiveEnd.toDate(),
    joinedDuringCycle:
      joined.isAfter(start, "day") && !joined.isAfter(end, "day"),
    exitedDuringCycle:
      Boolean(exited?.isAfter(start, "day")) && Boolean(exited?.isBefore(end, "day")),
  };
};
