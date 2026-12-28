# Time in Hakeem

A day starts at wake-up in New York and may end after midnight. Use the actual end date. Intervals include the start minute and exclude the end minute. Spring clock gaps are rejected. An ambiguous autumn time uses the earlier occurrence.

## Reading the six numbers

- **Productive** counts time in one or more work activities, excluding time spent on personal activities or breaks.
- **Personal & breaks** counts their combined time once, even when two entries overlap.
- **Time travelled** includes the entire journey. Working or taking a break during the trip leaves its duration unchanged.
- **Delivery** includes the entire delivery, even during a trip, call or break.
- **Buffer** covers awake minutes with no timed activity of any type.
- **Awake** is elapsed time from wake to sleep or the current cutoff. Never add the category figures to calculate it.

A trip from 8 AM to 4 PM with work from 9 AM to noon and study from 1 PM to 3 PM shows 8 hours travelled, 3 hours productive, 2 hours personal, zero buffer and 8 hours awake. If study moves to 11 AM–1 PM, productive time becomes 2 hours. Travel remains 8 hours.

Each category counts simultaneous intervals of that type once. The individual rows retain their original times. On the overview strip a minute has room for a single color. Its draw order is personal or break, work, travel, delivery, buffer. The strip never determines trip or delivery totals. Open Timeline to see the separate bars.

## Status and timing

- Pending can have no times or an already logged interval.
- In Progress needs a start and no end. Starting another activity leaves existing timers running.
- On Hold stops timing at the supplied end. Resume opens a new linked interval. The original interval stays on the timeline.
- Completed requires an actual end. The editor never guesses a duration.
- Cancelled without times counts zero. If time was spent, keep both start and end and that time still counts.

Review the activity before approving. For older rows without a status, an end means Completed and a missing end means In Progress. The report for a day without sleep is partial. Set end times and approve bedtime to finish running intervals. Day off and Vacation retain the personal timeline.

Raw activity spans in CSV files may overlap. Use the daily summary for totals. History exports contain matching entries. HTML reports are standalone files. JSON backups retain the original records.

## Personal day rules

- A missing wake time allows entry. The day totals remain zero until wake-up is known. The activity list keeps the actual times.
- An earlier end clock on the same date rolls forward one night. Review the resulting date before saving. Only an In Progress timer keeps an older day live after midnight, until you hold or finish it or approve its end at bedtime. A pending start without an end accrues only on the open calendar day. Clearing bedtime never reopens finished entries.
- Half day counts actual times. Day off and Vacation exclude work from productive totals. Personal, travel, delivery and awake time remain visible. Stripes indicate minutes covered only by excluded work. They are already logged, so the buffer stays unchanged. Restoring Working restores credit.
- Each range covers up to 62 inclusive dates. Only the day status changes. Each date is saved separately with a revision check. An interruption reports how far the save got. Refresh before resuming.
- The calendar starts on Monday. Choose Dashboard for weekly or monthly breakdowns. Month edges clip weeks. All months shows a full calendar year. Select a date to inspect entries. Period totals sum waking days. Open includes In Progress and On Hold. Pending and Cancelled work spans are shown separately for reference and never added again.
- Settings manages labels. Categories provide defaults. An activity can override its own type. A custom type counts as an existing type. Custom statuses use Pending, Completed or Cancelled. The two timer controls remain built in. Removing a custom category shows Operations and keeps the logged type. Removing a custom status shows Pending. Removing a custom type retains the underlying time classification.
- Day and period reports remain private until you share a downloaded file. The task summary shows saved plans only. It does not send messages or check outside calendars.
