# Time accounting

The waking date identifies a day. Enter a full local date and minute for each activity boundary. For an overnight entry, use tomorrow's date for the end. New York daylight saving gaps are rejected. When the same local minute occurs twice in autumn, this version uses its first occurrence.

1. Collect the wake, sleep and activity boundaries. A minute belongs to an interval starting at that minute, and leaves it at the end.
2. At each interval use the highest active category in this order: personal or break, work, travel, delivery, buffer.
3. Add each elapsed minute once. Keep the full elapsed duration of each activity for the timeline.
4. End-of-day approval closes remaining open activities at their reviewed times. Finished entries retain their end times. Gaps remain buffer. Days off and vacation retain the same time calculation.

For a shift from 11 PM to 1 AM, a 12:15–12:30 AM break leaves 105 productive minutes and 15 personal minutes. Searching the second calendar date at 12:20 AM returns both rows. A report on the waking date accounts for those 120 minutes only once.

While a day is still open, ongoing entries for today's date count until the current minute. For earlier dates the report is partial until actual ends are entered. A missing end is searchable by its start on a past date. The opening time on a past day should always be verified. A repeated clock hour may need manual reconciliation.

## Report types

Daily CSV exports include raw activity spans and a separate time balance. Filtered exports contain raw rows only. Never sum overlapping row durations as productivity. CSV fields are quoted, and common spreadsheet formula prefixes are escaped. HTML reports are standalone readable files. JSON exports retain raw text for safekeeping.
