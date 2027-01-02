// Recurring snooze: advance a snoozed tab to its next occurrence after a restore.
// Shared by popup (manual «Open Now») and background (alarm-driven restore).
// Pure logic, no chrome.* — tested by tests/check-repeat.js.

// Supported repeat modes (stored on snoozedTabs records as tab.repeat; absent = one-shot)
const REPEAT_TYPES = ['daily', 'weekdays', 'weekly'];

// Next occurrence strictly after `now`, or null for unknown/missing repeat.
//   daily / weekdays — re-anchored to the same wall-clock time (stable across DST);
//   weekly — same weekday, exactly 7 days from the previous scheduledTime.
function advanceRepeatTime(scheduledTime, repeat, now) {
  if (!REPEAT_TYPES.includes(repeat)) return null;
  if (typeof scheduledTime !== 'number' || typeof now !== 'number') return null;

  if (repeat === 'weekly') {
    const t = new Date(scheduledTime);
    let guard = 0;
    while (t.getTime() <= now && guard++ < 520) {
      t.setDate(t.getDate() + 7);
    }
    return t.getTime() > now ? t.getTime() : null;
  }

  const base = new Date(scheduledTime);
  const t = new Date(now);
  t.setHours(base.getHours(), base.getMinutes(), base.getSeconds(), 0);
  // Bound the skip loop: one past-day bump + at most 2 weekend skips per step
  let guard = 0;
  while (guard++ < 10) {
    if (t.getTime() <= now) {
      t.setDate(t.getDate() + 1);
    } else if (repeat === 'weekdays' && (t.getDay() === 0 || t.getDay() === 6)) {
      t.setDate(t.getDate() + 1);
    } else {
      break;
    }
  }
  return t.getTime() > now ? t.getTime() : null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { advanceRepeatTime, REPEAT_TYPES };
}
