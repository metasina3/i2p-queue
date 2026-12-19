# Attendance and display settings

The final owner revision builds on [Design B and presentation rooms](TV-B-ROOMS.md). The light TV keeps the three official marks and thin orange card borders. The title «ایده تا محصول دانشگاه ارومیه» is centered between the marks. Staff use the same number-field styling. Room text has a light fill and appears when a faculty has a room configured.

## Staff workflow

1. From «آماده», choose «نوبت بعدی» to call number ۱.
2. Under «وضعیت حضور», choose the green «وارد شد» check or the red «حضور نیافت» cross. The selected control remains marked. The current number stays on screen.
3. Choose «نوبت بعدی» and confirm when ready to call the next number. If the current call is still waiting for a decision, the panel displays «ابتدا وضعیت حضور تیم فعلی را مشخص کنید.»
4. Use «بازگشت به عقب» to undo the last eligible action. Undoing attendance restores the same number to the called state.

The administrator can also record attendance from the faculty queue dialog. After a no-show, TV keeps the same number in the called color and completes any heartbeat already running. A new heartbeat starts only on a new call. Only staff and administrators see the absence, and undo is recorded as a separate event. The server validates each action against the latest faculty revision inside its transaction. The queue advances only on a deliberate next action.

## Display settings

Open «تنظیمات نمایش» in the manager panel (`/queue/admin/display` with the default base path). Each of the four states has a color picker and a preview. The absent color applies to the staff and manager panels. The app selects a legible foreground automatically. The reset button loads the original colors into the preview. Select «ذخیرهٔ رنگ‌ها» to apply the preview to TV and staff. If someone saves a newer palette first, load the current colors before editing again.

| State | Default |
| --- | --- |
| آماده | `#e3e8e5` |
| فراخوانده‌شده | `#b95b11` |
| در حال ارائه | `#2d679c` |
| غایب | `#743b52` |

A new call animates the whole card. It expands by 5% on the stronger beat, eases back, and expands by 3% on the second beat. The pair repeats once after a pause and finishes in 3.6 seconds. The number field reaches red (`#b83931`) on the stronger beat and returns to the current called color. The grid reserves room for simultaneous calls. Reduced-motion mode skips the heartbeat. Reconnect snapshots, attendance, undo, room edits and palette updates produce no new heartbeat. The app plays no audio.

See [browser evidence and recording](QA.md#attendance-and-display-settings), [API and storage](ARCHITECTURE.md) and [operating and rollback instructions](OPERATIONS.md).
