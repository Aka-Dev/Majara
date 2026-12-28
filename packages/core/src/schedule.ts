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
const SCHEDULE_WINDOW_MINUTES = 60;

export interface LocalDateParts {
  dateKey: string; // YYYY-MM-DD in the target timezone
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  hour: number; // 0 .. 23
  minute: number; // 0 .. 59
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
    minute: "2-digit",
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
  const minute = Number.parseInt(byType.get("minute") ?? "0", 10);
  const dayOfWeek = WEEKDAY_MAP[weekdayStr] ?? 0;

  return {
    dateKey: `${year}-${month}-${day}`,
    dayOfWeek,
    hour,
    minute,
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

  const minute = schedule.minute ?? 0;
  const timeLabel = `${String(schedule.hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${schedule.timezone}`;
  const frequency = schedule.frequency ?? "weekly";

  if (frequency === "daily") {
    return `Daily · ${timeLabel}`;
  }

  const days = resolveAllowedDays(schedule);
  const dayText = days.map((d) => SHORT_DAY_LABELS[d] ?? "Fri").join(", ");
  return `${dayText} · ${timeLabel}`;
}

/**
 * Pure predicate used by the scheduled dispatcher to determine whether a stream
 * should run right now (supporting daily, weekly, and custom multi-day schedules
 * with hour + minute precision and a catch-up window for cron jitter).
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
  const scheduledMinute = schedule.minute ?? 0;
  const scheduledTotalMinutes = schedule.hour * 60 + scheduledMinute;
  const currentTotalMinutes = currentLocal.hour * 60 + currentLocal.minute;
  const scheduledTimeStr = `${String(schedule.hour).padStart(2, "0")}:${String(scheduledMinute).padStart(2, "0")}`;
  const currentTimeStr = `${String(currentLocal.hour).padStart(2, "0")}:${String(currentLocal.minute).padStart(2, "0")}`;
  const allowedDays = frequency === "daily" ? null : resolveAllowedDays(schedule);

  let targetDateKey: string | null = null;
  const sameDayDiff = currentTotalMinutes - scheduledTotalMinutes;

  if (sameDayDiff >= 0 && sameDayDiff < SCHEDULE_WINDOW_MINUTES) {
    if (allowedDays && !allowedDays.includes(currentLocal.dayOfWeek)) {
      return {
        due: false,
        reason: `Local day ${currentLocal.dayOfWeek} is not in configured days [${allowedDays.join(", ")}] (${schedule.timezone}).`,
      };
    }
    targetDateKey = currentLocal.dateKey;
  } else {
    const minutesPerDay = 24 * 60;
    const rolloverOverflow = scheduledTotalMinutes + SCHEDULE_WINDOW_MINUTES - minutesPerDay;
    if (rolloverOverflow > 0 && currentTotalMinutes < rolloverOverflow) {
      const elapsedMinutes = minutesPerDay - scheduledTotalMinutes + currentTotalMinutes;
      const scheduledDayInstant = new Date(now.getTime() - elapsedMinutes * 60_000);
      const prevLocal = getLocalDateParts(scheduledDayInstant, schedule.timezone);
      if (allowedDays && !allowedDays.includes(prevLocal.dayOfWeek)) {
        return {
          due: false,
          reason: `Local day ${prevLocal.dayOfWeek} is not in configured days [${allowedDays.join(", ")}] (${schedule.timezone}).`,
        };
      }
      targetDateKey = prevLocal.dateKey;
    }
  }

  if (!targetDateKey) {
    if (allowedDays && !allowedDays.includes(currentLocal.dayOfWeek)) {
      return {
        due: false,
        reason: `Local day ${currentLocal.dayOfWeek} is not in configured days [${allowedDays.join(", ")}] (${schedule.timezone}).`,
      };
    }
    return {
      due: false,
      reason: `Local time ${currentTimeStr} is outside configured window starting at ${scheduledTimeStr} (${schedule.timezone}).`,
    };
  }

  if (schedule.lastScheduledRunAt) {
    const lastRunDate = new Date(schedule.lastScheduledRunAt);
    if (!Number.isNaN(lastRunDate.getTime())) {
      const elapsedSinceLastRunMs = now.getTime() - lastRunDate.getTime();
      if (elapsedSinceLastRunMs >= 0 && elapsedSinceLastRunMs < SCHEDULE_WINDOW_MINUTES * 60_000) {
        return {
          due: false,
          reason: `Already ran recently (${targetDateKey}) in ${schedule.timezone}.`,
        };
      }

      const lastLocal = getLocalDateParts(lastRunDate, schedule.timezone);
      const lastLocalMinutes = lastLocal.hour * 60 + lastLocal.minute;
      const isSpilloverOfPreviousDay =
        lastLocal.dateKey === targetDateKey &&
        lastLocalMinutes < SCHEDULE_WINDOW_MINUTES &&
        scheduledTotalMinutes > 24 * 60 - SCHEDULE_WINDOW_MINUTES;

      if (lastLocal.dateKey === targetDateKey && !isSpilloverOfPreviousDay) {
        return {
          due: false,
          reason: `Already ran today (${targetDateKey}) in ${schedule.timezone}.`,
        };
      }
    }
  }

  return {
    due: true,
    reason: `Matched ${frequency} scheduled window (${targetDateKey} ${scheduledTimeStr}, checked at ${currentTimeStr} in ${schedule.timezone}).`,
  };
}
