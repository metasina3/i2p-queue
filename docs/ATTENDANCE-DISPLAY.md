# Attendance and display settings

The final owner revision builds on [Design B and presentation rooms](TV-B-ROOMS.md). The light TV keeps the three official marks and thin orange card borders. The title «ایده تا محصول دانشگاه ارومیه» is centered between the marks. Staff use the same number-field styling. Room text has a light fill and appears when a faculty has a room configured.

## Staff workflow

1. From «آماده», choose «نوبت بعدی» to call number ۱.
2. Under «وضعیت حضور», choose the green «وارد شد» check or the red «حضور نیافت» cross. The selected control remains marked. The current number stays on screen.
3. Choose «نوبت بعدی» and confirm when ready to call the next number. If the current call is still waiting for a decision, the panel displays «ابتدا وضعیت حضور تیم فعلی را مشخص کنید.»
4. Use «بازگشت به عقب» to undo the last eligible action. Undoing attendance restores the same number to the called state.

The administrator can also record attendance from the faculty queue dialog. After a no-show, TV keeps the same number in the called color but stops the heartbeat immediately. An explicit absence label and the recent attendance history are only available to staff or administrators as appropriate. Undo is recorded as a separate event. The server validates each action against the latest faculty revision inside its transaction. The queue advances only on a deliberate next action.

## Display settings

Open «تنظیمات نمایش» in the manager panel (`/queue/admin/display` with the default base path). Each of the four states has a color picker and a preview. The absent color applies to the staff and manager panels. The app selects a legible foreground automatically. The reset button loads the original colors into the preview. Select «ذخیرهٔ رنگ‌ها» to apply the preview to TV and staff. If someone saves a newer palette first, load the current colors before editing again.

در بخش «اندازهٔ متن کارت‌های تلویزیون» سه کنترل جداگانه برای نام دانشکده، محل ارائه و شمارهٔ نوبت وجود دارد. بازهٔ هر کنترل ۷۰ تا ۱۴۰ درصد و مقدار پیش‌فرض ۱۰۰ درصد است. پیش‌نمایش هم‌زمان با تغییر کنترل‌ها به‌روز می‌شود. دکمهٔ «ذخیرهٔ اندازه‌ها» تنظیم را در SQLite نگه می‌دارد و به نمایشگرهای متصل می‌فرستد. برای برگشت به مقدارهای اولیه، «بازنشانی اندازه‌ها» را بزنید و ذخیره کنید. تنظیم برای همهٔ کارت‌های عمومی است و فضای نام، محل و شماره بر اساس اندازه‌های انتخابی بین آن‌ها تقسیم می‌شود. اگر متن خیلی بلند باشد، اندازه به‌قدری کاهش می‌یابد که کامل در کارت جا بگیرد.

| State | Default |
| --- | --- |
| آماده | `#e3e8e5` |
| فراخوانده‌شده | `#b95b11` |
| در حال ارائه | `#2d679c` |
| غایب | `#743b52` |

A pending call animates the whole card. It expands by 5% on the stronger beat, eases back, and expands by 3% on the second beat. The 3.6-second cycle repeats until attendance is resolved. The number field reaches red (`#b83931`) on the stronger beat and returns to the current called color. The grid reserves room for simultaneous calls. Reduced-motion mode skips the heartbeat. A live snapshot resumes the heartbeat for unresolved attendance (including reconnects and undoing attendance). Disconnecting, recording presence or absence, or resetting stops it; room and palette edits do not restart the cycle. The app plays no audio.

See [browser evidence and recording](QA.md#attendance-and-display-settings), [API and storage](ARCHITECTURE.md) and [operating and rollback instructions](OPERATIONS.md).

### فراخوان ادامه‌دار و نمایش فشرده منشی

تا زمانی که منشی حضور یا غیبت نوبت فراخوان‌شده را ثبت نکرده است، ضربان صفحه نمایش و پنل منشی ادامه دارد؛ پس از رفرش یا اتصال مجدد نیز وضعیت جاری مبناست. هنگام قطع اتصال، نمای آخرین نوبت بدون حرکت حفظ می‌شود. در سیستم‌هایی که کاهش حرکت را ترجیح می‌دهند، نمایش ثابت و رنگ‌بندی حفظ می‌شود. غیبت روی نمایش عمومی برچسب جدا ندارد، اما ضربان متوقف می‌شود.

در پنل مدیر، نوبت فعلی و حداکثر سه نوبت قبلی همان دور، با نتیجه واقعی حضور و رنگ ذخیره‌شده نمایش داده می‌شوند. بازگشت به عقب و بازنشانی شمارنده بلافاصله این خلاصه را اصلاح می‌کنند. در پنل منشی، کنترل‌ها در نمای اول هستند؛ راهنمای نصب و نمایش رمز در پنجره جدا باز می‌شوند.


### نمای زنده نوبت‌ها در پنل مدیر

- در پنل مدیر «نمای زنده نوبت‌ها» را انتخاب کنید (همچنین `admin#timeline`). همه دانشکده‌ها، حتی غیرفعال یا بدون نوبت، با ترتیب تنظیم‌شده نمایش داده می‌شوند.
- روز را با دکمه‌های روز قبل/بعد یا امروز انتخاب کنید. روز در تقویم شمسی و زمان فراخوان و ثبت وضعیت، با ساعت ایران و دقیقه نمایش داده می‌شود. نوبت متعلق به تاریخ فراخوان است؛ اگر ثبت وضعیت بعد از نیمه‌شب انجام شود، زمان دقیق آن روی همان کارت می‌ماند.
- نوبت‌ها از جدید به قدیم هستند. کل جدول را افقی پیمایش کنید؛ ستون دانشکده ثابت می‌ماند. رنگ‌ها همان پالت مدیر هستند.
- داده‌ها از تاریخچه کامل SQLite استخراج می‌شوند؛ بازگشت به عقب تغییر لغوشده را حذف می‌کند و بازنشانی، دور تازه‌ای شروع می‌کند بدون حذف سوابق قبلی. نوبت قدیمی بدون تعیین وضعیت با «نامشخص» مشخص می‌شود.
- تغییرات با پیام WebSocket به‌صورت خودکار دریافت می‌شوند؛ در قطع اتصال آخرین اطلاعات همان روز حفظ می‌شود. API فقط برای مدیر احرازشده قابل دسترس است و از سقف ۱۰۰ رویداد بخش تاریخچه استفاده نمی‌کند. نیاز به مهاجرت دیتابیس نیست.
