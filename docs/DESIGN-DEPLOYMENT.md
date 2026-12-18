# طراحی و استقرار

## جهت بصری پیشنهادی

محصول: کنترل بی‌درنگ نوبت جلسات ارائه و تابلو راهنمای حضوری جشنواره. شخصیت: رسمی، خوانا، دقیق. محیط: تابلو راهنمای دانشگاه و هویت بصری I2P. مرکز توجه: شماره‌های بزرگ و رنگ وضعیت. امضا: نشان اتصال واقعی در پایین راست نمایشگر.

برند و لوگوی رسمی I2P و دانشگاه ارومیه در مرحله پیاده‌سازی از سایت رسمی (یا فایل تأییدشده مسئول جشنواره) بررسی شود. رنگ برند و حق استفاده/بازنشر هنوز راستی‌آزمایی نشده‌اند؛ اگر حق بازنشر عمومی مشخص نیست، لوگو از مسیر فایل محیط عملیاتی و خارج از Git تأمین شود.

## نمایشگر

- صفحه عمومی بدون ورود، قابل مشاهده روی 1080p/4K و دستگاه موبایل؛ دکمه ورود به تمام‌صفحه فقط در صورت نیاز و بدون اشغال دائمی فضا.
- هدر جمع‌وجور با دو لوگوی معتبر. هر باکس فقط نام دانشکده و عدد؛ برای دسترس‌پذیری، نام حالت به شکل aria-label ارائه شود، نه متن قابل مشاهده اضافی.
- اعداد فارسی با Intl.NumberFormat('fa-IR', {useGrouping:false, numberingSystem:'arabext'}) و tabular-nums؛ بدون صفر پیشرو. قبل از فراخوان هیچ شماره فعال نیست.
- پس‌زمینه خنثی و رنگ وضعیت با کنتراست بررسی‌شده: سبز آرام برای ارائه، قرمز آجرگون برای فراخوان، خاکستری برای آماده. رنگ قطعی نهایی بعد از بررسی برند و نمایشگر واقعی.
- افکت فراخوان یک pulse ملایم در مرز یا تغییر کوتاه سطح رنگ، بدون چشمک سریع و بدون صدا؛ فقط در رخداد جدید، نه هنگام reconnect یا ارائه. reduced-motion رعایت شود.
- نشان آنتن کوچک سبز در پایین سمت راست فیزیکی صفحه هنگام اتصال؛ در قطعی به‌صورت نواری با پیام «اتصال قطع شده»، بدون تغییر چیدمان اصلی.
- چیدمان خودکار بر اساس تعداد دانشکده‌ها، حفظ اندازه قابل خواندن و آزمون فاصله دید. در تعداد بسیار زیاد به‌جای ریزکردن نام یا مخفی‌کردن دانشکده‌ها، راهکار نمایشگر با مسئول جشنواره نهایی شود.

## منشی و مدیر

- ورود منشی فقط یک فیلد رمز، بدون نام کاربری یا اطلاعات تیم.
- منشی فقط سه عمل واضح: نوبت بعدی، ورود به جلسه، بازگردانی آخرین تغییر. از دکمه غیرفعال برای عمل غیرمجاز استفاده شود. نتیجه از سرور، نه افزایش optimistic.
- مدیر: فهرست دانشکده‌ها و وضعیت آنها، افزودن و ویرایش، مرتب‌سازی، فعال/غیرفعال‌کردن، تغییر رمز و کنترل شمارنده. تایید برای بازنشانی و اقدامات مخرب.
- RTL بومی با lang=fa، جهت منطقی چیدمان، متن کوتاه فارسی، یک خانواده تایپ مناسب فارسی (مثلاً Vazirmatn اگر با برند ناسازگار نباشد)، بدون تزیین یا حرکت نامرتبط.
- بازبینی طراحی با [Unslop](https://github.com/heydamir/unslop) اثر Damir Sokolovsky (CC BY 4.0)، شامل چیدمان، کنتراست، تایپ، زبان، حرکت و RTL. این سند فقط برنامه بازبینی است؛ هنوز UI ساخته نشده است.

## هدف استقرار

مسیر پیشنهادی production: https://i2p.urmia.ac.ir/queue/ . محیط تست و مسیر نهایی: دامنه و base path که مسئول پروژه یا مسئول فنی تعیین می‌کند.

### تنظیم‌های قابل تغییر در .env (زمان اجرا)

```dotenv
PUBLIC_ORIGIN=https://i2p.urmia.ac.ir
BASE_PATH=/queue
APP_PORT=8080
HOST_PORT=8080
HOST_BIND_ADDRESS=127.0.0.1
ADMIN_USERNAME=
ADMIN_PASSWORD=
```

این فقط نمونه مقادیر است. PUBLIC_ORIGIN فقط scheme، نام دامنه و پورت خارجی احتمالی را می‌گیرد؛ مسیر از BASE_PATH مستقل است. برای مثال PUBLIC_ORIGIN=https://example.com و BASE_PATH=/festival/queue آدرس عمومی https://example.com/festival/queue/ را می‌دهد؛ BASE_PATH=/ روی دامنه مستقل ریشه سایت را می‌گیرد. DNS، TLS و تنظیم server block با مسئول سرور است؛ تغییر env به‌تنهایی DNS یا certificate نمی‌سازد.

APP_PORT پورت داخل container است، HOST_PORT پورت روی host و HOST_BIND_ADDRESS آدرس bind میزبان. قرارداد Compose مورد انتظار: mapping با `${HOST_BIND_ADDRESS:-127.0.0.1}:${HOST_PORT:-8080}:${APP_PORT:-8080}` و تنظیم APP_PORT در runtime container. همان image باید بدون build مجدد کار کند. پورت، base path و healthcheck همگام باشند؛ اگر reverse proxy از شبکه Docker متصل است، upstream به نام سرویس و APP_PORT تغییر کند.

اصل: حفظ prefix تنظیم‌شده تا backend (بدون strip)، redirect زیرمسیر بدون slash به نسخه canonical دارای slash؛ در root redirect اضافه نداریم. static assets و React Router با base runtime، WebSocket زیر BASE_PATH/ws، عدم تداخل با مسیرهای سایت اصلی. مثال‌های پراکسی زیر با /queue و HOST_PORT=8080 هستند. اگر base تغییر کرد، matcher/location/redirect و upstream را نیز هماهنگ کنید. برای BASE_PATH=/ فقط روی دامنه/virtual host اختصاصی از location / یا handle catch-all استفاده کنید؛ هرگز مسیر اصلی سایت دانشگاه را ناخواسته در اختیار این برنامه قرار ندهید.

### نمونه پیشنهادی Caddy (نیازمند تطبیق با کانفیگ میزبان)

در بلوک site موجود، قبل از handler عمومی سایت، یا در route صریح مناسب:

```caddyfile
@i2p_queue path /queue /queue/*
handle @i2p_queue {
    reverse_proxy 127.0.0.1:8080
}
```

اپلیکیشن redirect و prefix را خودش مدیریت کند. Caddy reverse_proxy ارتقای WebSocket را مدیریت می‌کند. ترتیب handlerها و port واقعی در محیط تست بررسی شود.

### نمونه پیشنهادی Nginx (نیازمند تطبیق با کانفیگ میزبان)

در context http (در صورت نبود map مشابه):

```nginx
map $http_upgrade $i2p_connection_upgrade {
    default upgrade;
    ''      close;
}
```

در server بلوک میزبان:

```nginx
location = /queue {
    return 308 /queue/;
}

location ^~ /queue/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $i2p_connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 90s;
    proxy_send_timeout 90s;
    proxy_buffering off;
}
```

نبود trailing slash در proxy_pass عمدی است (preserve prefix). مثال‌ها برای localhost هستند؛ چنانچه پراکسی در Docker network جداگانه است، upstream با نام سرویس یا مسیر شبکه تأییدشده تنظیم شود. نمونه‌ها هنوز تست نشده‌اند و نباید بدون تطبیق، بررسی کانفیگ و تأیید محیط آزمایشی در production اجرا شوند.

## الزامات عملیات

- پیش از تغییر: بکاپ کانفیگ، تشخیص پراکسی واقعی از میزبان یا مسئول سرور، تعیین port و volume.
- بررسی کانفیگ، reload بدون قطعی سایت اصلی، smoke test مسیرهای برنامه و WebSocket و مسیرهای قبلی سایت.
- نسخه مشخص image، یک instance، volume پایدار SQLite، healthcheck و restart policy؛ bind محلی یا شبکه خصوصی سرویس.
- HTTPS معتبر، حداقل دسترسی، محدودیت اندازه درخواست و لاگ بدون راز.
- بکاپ آنلاین و تست بازیابی، ارائه دستورهای deployment/rollback بعد از ساخت Docker Compose واقعی؛ برنامه هیچ رمز پیش‌فرض ندارد.

## Docker و چرخه انتشار

قرارداد مورد انتظار برای نسخه اجرایی (هنوز ارائه نشده است):

- Dockerfile چندمرحله‌ای: ساخت React و Go و بسته‌بندی سرویس در runtime کوچک با کاربر غیر root؛ SQLite روی volume پایدار، خارج از لایه image.
- Compose تولید از image نسخه‌دار `ghcr.io/metasina3/i2p-queue:vX.Y.Z` استفاده کند؛ یک instance، healthcheck و restart policy. نام دقیق image tag در اولین Release ثبت می‌شود.
- `.env.example` در مخزن؛ فایل `.env` واقعی فقط روی میزبان و با دسترسی محدود. `ADMIN_USERNAME` و `ADMIN_PASSWORD` برای bootstrap نخست تعیین شوند. رمزها build-time نیستند. نسخه image، PUBLIC_ORIGIN، BASE_PATH، APP_PORT، HOST_PORT، HOST_BIND_ADDRESS و secretهای دیگر به‌صورت جداگانه مستند شوند.
- برای استقرار، پس از انتخاب نسخه موجود و تنظیم .env، دستورهای استاندارد `docker compose pull` و `docker compose up -d`؛ بدون نیاز به clone یا build کل سورس در سرور در صورت دریافت فایل‌های استقرار Release.
- GitHub Actions: روی PR و push آزمون و build؛ روی tag نسخه معتبر پس از موفقیت آزمون‌ها، push ایمیج به GitHub Container Registry (GHCR) با GITHUB_TOKEN و مجوز package write در job انتشار؛ برچسب OCI مرتبط با مخزن و نسخه، image tag ثابت و SHA/digest ثبت شود.
- GitHub Release شامل نسخه، تغییرات، دستور pull، compose و .env.example قابل دانلود و راهنمای proxy / backup / rollback. هیچ .env واقعی، SQLite اجرایی، رمز یا کلید در artifact منتشر نشود.
- بررسی شود package GHCR عمومی و به مخزن متصل است؛ اگر انتشار نخست package را خصوصی ایجاد کرد، visibility به‌صورت جداگانه طبق درخواست صاحب پروژه روی public تنظیم و pull بدون احراز هویت آزمایش شود.
- از deploy صرفاً با latest خودداری شود؛ نسخه قابل شناسایی برای rollback نگه‌داری و backup قبل از migration تهیه شود.
