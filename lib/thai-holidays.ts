export interface ThaiHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

const THAI_HOLIDAY_ICS_URL =
  "https://calendar.google.com/calendar/ical/th.th%23holiday%40group.v.calendar.google.com/public/basic.ics";

let cachedHolidays: ThaiHoliday[] | null = null;
let cacheExpiresAt = 0;

function parseIcsEvents(icsText: string): ThaiHoliday[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const map = new Map<string, string>();
  let inEvent = false;
  let dateStr = "";
  let summary = "";

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      dateStr = "";
      summary = "";
      continue;
    }
    if (line === "END:VEVENT") {
      if (inEvent && dateStr && summary && !map.has(dateStr)) {
        map.set(dateStr, summary);
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    if (line.startsWith("DTSTART")) {
      const m = /:(\d{4})(\d{2})(\d{2})/.exec(line);
      if (m) dateStr = `${m[1]}-${m[2]}-${m[3]}`;
    } else if (line.startsWith("SUMMARY")) {
      const idx = line.indexOf(":");
      if (idx !== -1) {
        summary = line
          .slice(idx + 1)
          .replace(/\\,/g, ",")
          .replace(/\\;/g, ";")
          .replace(/\\n/g, " ")
          .trim();
      }
    }
  }

  return Array.from(map.entries())
    .map(([date, name]) => ({ date, name }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function getThaiPublicHolidays(): Promise<ThaiHoliday[]> {
  const now = Date.now();
  if (cachedHolidays && now < cacheExpiresAt) {
    return cachedHolidays;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(THAI_HOLIDAY_ICS_URL, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);

    if (!res.ok) return cachedHolidays ?? [];
    const text = await res.text();
    const parsed = parseIcsEvents(text);
    if (parsed.length > 0) {
      cachedHolidays = parsed;
      cacheExpiresAt = now + 12 * 60 * 60 * 1000;
    }
    return parsed;
  } catch {
    return cachedHolidays ?? [];
  }
}

export async function getUpcomingThaiHolidays(
  fromDateKey: string,
  limit = 3
): Promise<ThaiHoliday[]> {
  const all = await getThaiPublicHolidays();
  return all.filter((h) => h.date >= fromDateKey).slice(0, limit);
}
