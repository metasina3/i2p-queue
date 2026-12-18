# معماری و قرارداد رفتاری

## دامنه

یک شماره مستقل برای هر دانشکده. سیستم صف افراد نیست؛ فقط شمارنده و وضعیت جاری را نگه می‌دارد. نام سرگروه، ثبت نوبت، صف انتظار و صدا عمداً حذف شده‌اند. تحویل شماره‌ها خارج از سامانه است.

## مدل وضعیت

| حالت | شماره | نمایشگر |
| --- | --- | --- |
| idle | 0 (مقدار داخلی) | خط تیره و کارت خاکستری |
| called | 1 و بیشتر | همان شماره فارسی، قرمز ملایم |
| presenting | 1 و بیشتر | همان شماره فارسی، سبز ملایم |

- «نوبت بعدی» به‌صورت اتمیک current_number را یک واحد زیاد می‌کند و حالت را called می‌گذارد. اولین فراخوان ۱ است.
- «ورود به جلسه» فقط برای called مجاز است و بدون افزایش شماره، حالت را presenting می‌کند.
- فراخوان بعدی از called یعنی گذشتن از نوبت قبلی، و از presenting یعنی آغاز نوبت بعد از جلسه فعلی. در صورت جایگزینی نوبت فعلی، UI آن را روشن کند.
- «بازگردانی آخرین تغییر» عملیات جبرانی ثبت می‌کند و شماره و حالت قبلی را دقیقاً برمی‌گرداند؛ فقط آخرین تغییر قابل بازگردانی و با نسخه خوانده‌شده صحیح. منفی‌شدن شمارنده ممنوع است.
- «بازنشانی» مختص مدیر است: عدد ۰ و حالت idle، با تأیید صریح. بازنشانی خودکار روزانه نداریم. تاریخچه برای عیب‌یابی باقی می‌ماند.
- یک شماره همزمان برای هر دانشکده نمایش داده می‌شود. نمایش همزمان شماره فراخوان و شماره داخل جلسه در این نسخه نیست.

## ساختار پیشنهادی

```text
i2p-queue/
  backend/            Go API, WebSocket, migrations, tests
  frontend/           React + TypeScript (display, staff, admin)
  deploy/             Caddy/Nginx examples, Dockerfile, Compose
  docs/               operations, architecture, acceptance
  .github/workflows/  CI
```

خروجی React در انتشار production از همان سرویس Go تحت base path قابل تنظیم (پیش‌فرض /queue) سرو می‌شود. مسیرهای API و WS بر SPA fallback مقدم‌اند. در توسعه امکان Vite proxy وجود دارد.

## قرارداد runtime URL و شبکه

- PUBLIC_ORIGIN یک origin عمومی معتبر (scheme + host + optional port، بدون path/query/fragment)؛ با URL واقعی خارجی تطبیق داده شود. در production HTTPS لازم است؛ HTTP صرفاً در محیط توسعه محلی مستند و صریح.
- BASE_PATH پیش‌فرض /queue، قابل تنظیم به / یا زیرمسیرهای معتبر، حتی nested. نرمال‌سازی slash انتهایی و اعتبارسنجی path؛ رد dot-segment، path traversal، URL کامل، query، fragment و encoded separator. در root نباید // یا redirect loop تولید شود.
- APP_PORT پیش‌فرض 8080 و قابل تنظیم در محدوده پورت معتبر غیرممتاز؛ برنامه در container روی 0.0.0.0:APP_PORT گوش دهد. HOST_PORT و HOST_BIND_ADDRESS فقط برای انتشار از Compose روی میزبان هستند (پیش‌فرض 8080 و 127.0.0.1). دسترسی عمومی ترجیحاً از reverse proxy باشد، نه bind عمومی مستقیم.
- همان build/image روی origin، base path و portهای جدید بدون rebuild کار کند. backend runtime public config غیرحساس را در index یا bootstrap config امن فراهم کند؛ React Router basename و asset base در runtime تعیین شوند. مسیرهای static و dynamic imports، favicon/font، API، WS، redirect و لینک‌ها بدون literal /queue تولید شوند. هیچ secret به config frontend نرود.
- مسیر API زیر BASE_PATH/api و WS زیر BASE_PATH/ws؛ WebSocket از scheme و host درست خارجی (HTTPS → WSS) و همان prefix ساخته شود. cookie path برابر base path مؤثر (برای root برابر /) باشد و کنترل Origin براساس PUBLIC_ORIGIN و reverse proxy مورد اعتماد انجام شود. redirectها نباید Host دلخواه کاربر را اعتماد کنند.
- healthcheck با port و path مؤثر کار کند؛ تغییر base path/port نباید نیازمند دیتابیس جدید باشد. بعد از تغییر origin یا cookie path، ورود مجدد ممکن است لازم باشد.
- نمونه مسیرها در این سند با /queue پیش‌فرض هستند؛ در استقرار واقعی از base path تنظیم‌شده پیروی می‌کنند.

## ذخیره‌سازی

SQLite محلی روی volume پایدار در یک instance writable؛ هیچ سرویس PostgreSQL یا Redis لازم نیست.

- faculties: شناسه ثابت، نام، ترتیب، فعال بودن، شماره فعلی، حالت، revision، updated_at
- faculty_credentials: رمز hashشده و نسخه رمز (برای ابطال نشست بعد از تغییر)
- admin_credentials: نام کاربری یکتا، رمز hashشده مستقل و نسخه اعتبارنامه
- sessions: شناسه نشست hashشده، نقش، دانشکده مجاز، انقضا
- queue_events: شناسه عملیات یکتا scoped به دانشکده/عامل، عمل، مقدار قبل و بعد، نسخه، زمان و اطلاعات حداقلی برای audit

قیود schema برای حالت، عدد غیرمنفی، وابستگی‌ها و کلیدهای یکتا؛ migration تراکنشی. تراکنش کوتاه و سریالی برای تغییر شمارنده، ثبت رخداد و افزایش revision؛ broadcast تنها بعد از commit. عدم موفقیت broadcast، commit را rollback نمی‌کند؛ reconnect و snapshot وضعیت را ترمیم می‌کنند.

## قرارداد پیشنهادی HTTP

تمام مسیرها زیر BASE_PATH/api/ هستند (با مقدار پیش‌فرض: /queue/api/).

| Method | Path | Role |
| --- | --- | --- |
| POST | /auth/staff/login | عمومی (رمز اختصاصی یکتای دانشکده؛ محدودیت تلاش) |
| POST | /auth/admin/login | عمومی (مدیر) |
| POST | /auth/logout | نشست معتبر |
| GET | /auth/me | نشست معتبر |
| GET | /public/state | عمومی، فقط دانشکده‌های فعال و شماره/وضعیت/نسخه |
| GET | /staff/state | منشی همان دانشکده |
| POST | /staff/actions | منشی همان دانشکده |
| GET/POST | /admin/faculties | مدیر |
| PATCH | /admin/faculties/:id | مدیر |
| POST | /admin/faculties/:id/password | مدیر |
| POST | /admin/faculties/:id/actions | مدیر |
| GET | /admin/events | مدیر |

عملیات تغییر state دارای action، expected_revision و operation_id یکتا است. API برای تغییر تکراری، همان نتیجه را برگرداند و برای نسخه قدیمی 409 و وضعیت تازه. بررسی role و faculty_id همیشه سمت سرور انجام می‌شود، نه بر اساس ID ارسالی مرورگر.

## اتصال لحظه‌ای

یک WebSocket عمومی برای snapshot و تغییر وضعیت نمایشگر و کانال‌های مجاز برای انطباق پنل‌های ورودکرده (middleware احراز هویت و اعتبارسنجی Origin؛ عدم افشای نشست). دستورات تغییردهنده از HTTP با پاسخ صریح و همگام‌سازی/انتشار از WebSocket انجام شوند؛ این تفکیک قابلیت retry و ثبت اتمیک را ساده می‌کند.

- روی اتصال، snapshot کامل و نسخه‌ها؛ سرور ترتیب انتشار را تضمین کند یا client نسخه قدیمی را رد کند.
- پیام وضعیت شامل type، faculty_id، name، number، status، revision و ترتیب نمایش؛ هیچ رمز یا داده خصوصی ندارد.
- ping/pong در سرور همراه heartbeat قابل مشاهده در browser، با timeout محدود؛ reconnect نمایی با jitter و snapshot جدید.
- نمایشگر وضعیت آخر را در حافظه و یک cache محلی محدود حفظ کند؛ cache فقط برای نمایش stale است، نه منبع حقیقت.
- نشان متصل فقط پس از دریافت snapshot سرور سبز شود. در قطعی، متن «اتصال قطع شده» ظاهر شود.
- عملیات منشی/مدیر هنگام قطعی غیرفعال؛ هیچ افزایش optimistic یا صف آفلاین خودکار. در قطع وسط درخواست نتیجه commit با وضعیت سرور و operation_id بررسی شود.

## ایجاد حساب مدیر از محیط

- `ADMIN_USERNAME` و `ADMIN_PASSWORD` از فایل محلی `.env` توسط Compose به سرویس در زمان اجرا داده شوند؛ frontend مدیر فرم نام کاربری و رمز داشته باشد.
- در اولین راه‌اندازی با دیتابیس خالی، وجود هر دو مقدار معتبر و رمز قوی ضروری است؛ حساب مدیر با hash امن ایجاد شود. رمز ثابت یا پیش‌فرض وجود ندارد.
- راه‌اندازی مجدد با دیتابیس موجود نباید حساب مدیر یا رمز آن را خودکار بازنویسی کند. تغییر/بازیابی اعتبارنامه با فرمان مدیریتی صریح و مستند انجام شود و نشست‌های قبلی باطل شوند.
- `.env.example` تنها کلیدهای نمونه و مقادیر خالی/غیرحساس را دارد. `.env` واقعی خارج از Git، با دسترسی محدود روی میزبان؛ هرگز در Dockerfile، build args، frontend، image، log یا release artifact ذخیره نشود.
- منشی‌ها همچنان رمز-تنها و جدا از حساب مدیر هستند.

## امنیت و بهره‌برداری

- TLS از reverse proxy، WSS، cookie HttpOnly/Secure/SameSite و مسیر BASE_PATH مؤثر؛ CSRF/Origin برای mutation.
- رمز دانشکده باید یکتا و به‌اندازه کافی قوی باشد؛ برای شناسایی با رمز تنها، از شیوه lookup امن (HMAC با کلید جداگانه محیطی) و hash مقاوم در برابر brute-force (Argon2id) برای تأیید استفاده شود. رمز مدیر در payload، URL یا لاگ ثبت نشود.
- ابطال نشست‌های قبلی با تغییر رمز، غیرفعال کردن دانشکده یا خروج؛ محدودیت تلاش ورود عمومی و محافظت از منابع WebSocket.
- endpoint عمومی خواندنی است. هیچ query یا پیام WebSocket حق تغییر state ایجاد نمی‌کند.
- SQLite فقط از برنامه و ابزار عملیات در دسترس است؛ volume در مسیر عمومی سرو نشود. backup از API امن SQLite یا روش سازگار با WAL، نه کپی فایل خام در لحظه نوشتن.
- secretها، فایل محیط واقعی، دیتابیس و بکاپ خارج از Git. کد عمومی است اما بازنشر لوگوها جدا از مجوز نرم‌افزار بررسی شود.
