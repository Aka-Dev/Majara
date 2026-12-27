import type { ScheduleConfig, ScheduleConfigInput } from "./schemas.js";

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const SHORT_DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export interface LocalDateParts {
  dateKey: string; // YYYY-MM-DD in the target timezone
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  hour: number; // 0 .. 23
}

/**
 * Converts a Date instant into calendar parts in an IANA timezone using Intl.DateTimeFormat.
 * Handles the midnight quirk where some runtimes format 00:xx as hour "24".
 */
export function getLocalDateParts(date: Date, timezone: string): LocalDateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const byType = new Map(parts.map((p) => [p.type, p.value]));

  const weekdayStr = byType.get("weekday") ?? "Sun";
  const year = byType.get("year") ?? "1970";
  const month = byType.get("month") ?? "01";
  const day = byType.get("day") ?? "01";
  const rawHour = Number.parseInt(byType.get("hour") ?? "0", 10);
  const hour = rawHour === 24 ? 0 : rawHour;
  const dayOfWeek = WEEKDAY_MAP[weekdayStr] ?? 0;

  return {
    dateKey: `${year}-${month}-${day}`,
    dayOfWeek,
    hour,
  };
}

export interface ScheduleCheckResult {
  due: boolean;
  reason: string;
}

function resolveAllowedDays(schedule: ScheduleConfigInput): number[] {
  if (schedule.daysOfWeek && schedule.daysOfWeek.length > 0) {
    return Array.from(new Set(schedule.daysOfWeek)).sort((a, b) => a - b);
  }
  return [schedule.dayOfWeek ?? 5];
}

/**
 * Formats a schedule into a concise human-readable label for the dashboard.
 */
export function formatScheduleSummary(schedule: ScheduleConfig | ScheduleConfigInput): string {
  if (!schedule.enabled) {
    return "Paused";
  }

  const timeLabel = `${String(schedule.hour).padStart(2, "0")}:00 ${schedule.timezone}`;
  const frequency = schedule.frequency ?? "weekly";

  if (frequency === "daily") {
    return `Daily · ${timeLabel}`;
  }

  const days = resolveAllowedDays(schedule);
  const dayText = days.map((d) => SHORT_DAY_LABELS[d] ?? "Fri").join(", ");
  return `${dayText} · ${timeLabel}`;
}

/**
 * Pure predicate used by the hourly dispatcher to determine whether a stream
 * should run right now (supporting daily, weekly, and custom multi-day schedules).
 */
export function isScheduleDue(
  schedule: ScheduleConfig | ScheduleConfigInput,
  now: Date = new Date(),
): ScheduleCheckResult {
  if (!schedule.enabled) {
    return { due: false, reason: "Schedule is disabled." };
  }

  let currentLocal: LocalDateParts;
  try {
    currentLocal = getLocalDateParts(now, schedule.timezone);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { due: false, reason: `Invalid timezone "${schedule.timezone}": ${message}` };
  }

  const frequency = schedule.frequency ?? "weekly";

  if (frequency !== "daily") {
    const allowedDays = resolveAllowedDays(schedule);
    if (!allowedDays.includes(currentLocal.dayOfWeek)) {
      return {
        due: false,
        reason: `Local day ${currentLocal.dayOfWeek} is not in configured days [${allowedDays.join(", ")}] (${schedule.timezone}).`,
      };
    }
  }

  if (currentLocal.hour !== schedule.hour) {
    return {
      due: false,
      reason: `Local hour ${currentLocal.hour} does not match configured hour ${schedule.hour} (${schedule.timezone}).`,
    };
  }

  if (schedule.lastScheduledRunAt) {
    const lastRunDate = new Date(schedule.lastScheduledRunAt);
    if (!Number.isNaN(lastRunDate.getTime())) {
      const lastLocal = getLocalDateParts(lastRunDate, schedule.timezone);
      if (lastLocal.dateKey === currentLocal.dateKey) {
        return {
          due: false,
          reason: `Already ran today (${currentLocal.dateKey}) in ${schedule.timezone}.`,
        };
      }
    }
  }

  return {
    due: true,
    reason: `Matched ${frequency} scheduled window (${currentLocal.dateKey} hour ${currentLocal.hour} in ${schedule.timezone}).`,
  };
}
