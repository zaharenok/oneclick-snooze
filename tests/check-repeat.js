// Recurring snooze: advanceRepeatTime (next daily / weekdays / weekly occurrence)
const { advanceRepeatTime, REPEAT_TYPES } = require('../lib/repeat.js');

let failures = 0;
function check(name, actual, expected) {
  if (actual !== expected) {
    console.error(`FAIL: ${name}\n  expected ${expected} (${new Date(expected).toISOString()})\n  actual   ${actual} (${new Date(actual === null ? 'null' : new Date(actual).toISOString())})`);
    failures++;
  }
}

// 2027-01-02 is a Saturday. Reference: Fri 2027-01-01 21:00 UTC would shift with TZ;
// use plain epoch arithmetic on local Date objects like the module does.
const mk = (y, mo, d, h, mi, s = 0) => new Date(y, mo - 1, d, h, mi, s, 0).getTime();

const scheduled = mk(2027, 1, 1, 21, 0); // Fri Jan 1, 21:00

// daily: next occurrence strictly after `now`
check('daily before slot → same day 21:00', advanceRepeatTime(scheduled, 'daily', mk(2027, 1, 2, 9, 0)), mk(2027, 1, 2, 21, 0));
check('daily at slot (not strictly after) → next day', advanceRepeatTime(scheduled, 'daily', mk(2027, 1, 2, 21, 0)), mk(2027, 1, 3, 21, 0));
check('daily long overdue (SW asleep 3 days) → next day after now', advanceRepeatTime(scheduled, 'daily', mk(2027, 1, 5, 9, 0)), mk(2027, 1, 5, 21, 0));
// Stagger offset (+5 s queue slot) is preserved so recurring tabs keep their slot spacing
check('daily keeps stagger seconds', advanceRepeatTime(scheduled + 5000, 'daily', mk(2027, 1, 2, 9, 30)), mk(2027, 1, 2, 21, 0, 5));

// weekdays: Sat/Sun skipped (Jan 2 2027 = Sat, Jan 3 = Sun)
check('weekdays from Fri → Mon', advanceRepeatTime(scheduled, 'weekdays', mk(2027, 1, 2, 9, 0)), mk(2027, 1, 4, 21, 0));
check('weekdays Fri evening → Mon', advanceRepeatTime(scheduled, 'weekdays', mk(2027, 1, 1, 21, 30)), mk(2027, 1, 4, 21, 0));
check('weekdays from Wed → Thu', advanceRepeatTime(mk(2027, 1, 6, 9, 0), 'weekdays', mk(2027, 1, 6, 9, 0)), mk(2027, 1, 7, 9, 0));

// weekly: same weekday, exactly +7d steps from scheduledTime
check('weekly +7 days', advanceRepeatTime(scheduled, 'weekly', mk(2027, 1, 2, 9, 0)), mk(2027, 1, 8, 21, 0));
check('weekly +14 days when within same week', advanceRepeatTime(scheduled, 'weekly', mk(2027, 1, 7, 9, 0)), mk(2027, 1, 8, 21, 0));
// Fri Jan 29 21:00 is already past Sat Jan 30 09:00 → next step is Feb 5
check('weekly keeps weekday across a month', advanceRepeatTime(scheduled, 'weekly', mk(2027, 1, 30, 9, 0)), mk(2027, 2, 5, 21, 0));

// invalid / degenerate inputs
check('no repeat → null', advanceRepeatTime(scheduled, undefined, mk(2027, 1, 2, 9, 0)), null);
check('unknown repeat → null', advanceRepeatTime(scheduled, 'monthly', mk(2027, 1, 2, 9, 0)), null);
check('non-number scheduledTime → null', advanceRepeatTime('x', 'daily', mk(2027, 1, 2, 9, 0)), null);

// type list exported for callers that validate input
if (JSON.stringify(REPEAT_TYPES) !== JSON.stringify(['daily', 'weekdays', 'weekly'])) {
  console.error('FAIL: REPEAT_TYPES mismatch:', REPEAT_TYPES);
  failures++;
}

if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('check-repeat: all ok');
