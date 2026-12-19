# راهنمای نصب و بهره‌برداری I2P Queue

## راه‌اندازی با Docker Compose

۱. بسته `i2p-queue-deploy-<version>.tar.gz` مربوط به نسخه تأییدشده را از [GitHub Releases](https://github.com/metasina3/i2p-queue/releases) بگیرید. بسته هر نسخه digest همان image را در `.env.example` دارد. فایل‌ها را در یک پوشه ثابت کنار Docker Engine 25 یا جدیدتر و Compose v2 نگه دارید.

```sh
umask 077
read -r -p 'Release version (vX.Y.Z): ' queue_version
tar -xzf "i2p-queue-deploy-${queue_version}.tar.gz"
cd "i2p-queue-deploy-${queue_version}"
cp .env.example .env
chmod 600 .env
```

۲. `.env` را تنظیم کنید. `QUEUE_IMAGE` را با digest بسته نگه دارید. برای استفاده از یک volume ثابت بین پوشه‌های نسخه، `COMPOSE_PROJECT_NAME=i2p-queue` را تنظیم کنید. نمونه زیر برای پراکسی روی همان میزبان است.

```dotenv
PUBLIC_ORIGIN=https://queue.example.org
BASE_PATH=/queue
HOST_BIND_ADDRESS=127.0.0.1
HOST_PORT=8180
APP_PORT=8080
```

- `PUBLIC_ORIGIN` نشانی عمومی HTTPS تا نام دامنه و پورت است. `BASE_PATH` می‌تواند `/queue`، مسیر تو در تو مانند `/festival/rooms` یا `/` روی یک دامنه اختصاصی باشد. `HOST_PORT` پورت upstream پراکسی است و `APP_PORT` پورت غیرممتاز داخل کانتینر.
- دو بار فرمان زیر را اجرا کنید. نتیجه اول را در `STAFF_LOOKUP_KEY` و نتیجه دوم را در `FACULTY_PASSWORD_ENCRYPTION_KEY` ذخیره کنید و هر دو را در محل بازیابی حفاظت‌شده نگه دارید.

```sh
openssl rand -base64 32
openssl rand -base64 32
```

- برای دیتابیس تازه، `ADMIN_USERNAME` را با ۳ تا ۴۸ نویسه لاتین، رقم، نقطه، خط تیره یا زیرخط و `ADMIN_PASSWORD` را با یک رمز تصادفی یکتا (ترجیحاً ۲۴ نویسه یا بیشتر) تنظیم کنید. مقادیر دارای `$` را در فایل `.env` با نقل‌قول تکی درج کنید. پس از تأیید ورود اولیه، دو مقدار اولیه مدیر را در `.env` خالی و کانتینر را با `docker compose up -d --wait` بازسازی کنید. رمز ثبت‌شده در راه‌اندازی مجدد حفظ می‌شود.

۳. یکی از دو پراکسی زیر را تنظیم کنید، سپس سرویس را راه بیندازید.

```sh
docker compose pull
docker compose up -d --wait
docker compose ps
curl -fsS -o /dev/null https://queue.example.org/queue/healthz
```

پاسخ healthz باید `204` باشد. `docker compose logs --tail=80 queue` وضعیت راه‌اندازی برنامه را نشان می‌دهد. نمایشگر، `staff` و `admin` را باز کنید و در محیط آزمایشی یک فراخوان انجام دهید. سه نشان رسمی در image موجودند و خودکار بارگذاری می‌شوند. تنظیمات نمایش از مسیر `admin/display` زیر همان مسیر پایه باز می‌شود.

## پراکسی Caddy

DNS دامنه را به میزبان وصل کنید و دسترسی پورت‌های ۸۰ و ۴۴۳ را برای TLS فراهم کنید. این بلوک را به `/etc/caddy/Caddyfile` اضافه کنید. دامنه، مسیر و upstream باید با `.env` یکی باشند.

```caddyfile
queue.example.org {
    @queue path /queue /queue/*
    handle @queue {
        reverse_proxy 127.0.0.1:8180 {
            header_up X-Real-IP {remote_host}
        }
    }
    handle {
        respond 404
    }
}
```

```sh
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```

Caddy تبدیل HTTP به HTTPS و ارتقای WebSocket را انجام می‌دهد. اگر HTTPS از پورت عمومی غیراستاندارد استفاده می‌کند، پورت را در نشانی سایت و `PUBLIC_ORIGIN` بنویسید و برای سایت HTTP یک `redir` صریح به همان نشانی بگذارید. برای مسیر سفارشی هر دو مقدار matcher را عوض کنید. برای ریشه، `reverse_proxy` را مستقیماً در بلوک دامنه قرار دهید. `handle` مسیر کامل را به Go می‌رساند. [نمونه‌های آماده Caddy](../deploy/Caddyfile)

## پراکسی Nginx

ابتدا DNS و گواهی معتبر دامنه را آماده کنید. فایل مشترک پراکسی را نصب کنید و فقط بلوک HTTP و HTTPS مربوط به مسیر خود را از نمونه `deploy/nginx.conf` در `/etc/nginx/conf.d/i2p-queue.conf` قرار دهید. بخش‌های `map` و `upstream` را هم نگه دارید. نام دامنه، مسیر گواهی و پورت upstream را تنظیم کنید.

```sh
sudo install -m 0644 deploy/i2p-queue-proxy.inc /etc/nginx/i2p-queue-proxy.inc
sudo nginx -t
sudo systemctl reload nginx
```

برای مسیر سفارشی `location =` و `location ^~` را هماهنگ کنید. برای ریشه نمونه `location /` را انتخاب کنید. include مشترک مسیر را حفظ می‌کند و headerهای `Upgrade` و `Connection` را برای WSS می‌فرستد. گزارش دسترسی نمونه، query string را ثبت نمی‌کند. [پیکربندی کامل Nginx](../deploy/nginx.conf)

در هر دو پراکسی، `X-Real-IP` با آدرس اتصال کاربر جایگزین می‌شود. در صورت نیاز `TRUST_PROXY_CIDRS` را روی IP واقعی پراکسی مستقیم از دید کانتینر بگذارید، مثلاً آدرس gateway مشخص با `/32`. با مقدار خالی، محدودیت تلاش از آدرس همتای مستقیم استفاده می‌کند. مسیر داخلی Docker را فقط برای پراکسی در دسترس نگه دارید. HTTP فقط برای آزمون محلی با `ALLOW_INSECURE_HTTP=true` و origin صریح loopback مجاز است.

## اداره جشنواره

- **مدیر.** دانشکده را با نام، ترتیب و رمز یکتای تصادفی اضافه کنید. در «محل ارائه / اتاق» می‌توانید «اتاق ۱۰۱»، «سالن جلسات» یا هر برچسب متنی تا ۸۰ نویسه وارد کنید. «اتاق » در فرم ایجاد قابل ویرایش است. برای حذف محل، فیلد را خالی کنید. محل ثبت‌شده در نمایشگر عمومی و پنل منشی همان دانشکده به‌روزرسانی می‌شود و شماره و وضعیت جاری حفظ می‌شوند. از دکمه «دسترسی» برای ساخت رمزینه، کپی پیوند، چاپ یا دریافت تصویر و نمایش رمز استفاده کنید. پیوند به مدت ۲۴ ساعت قابل استفاده مجدد است. ساخت رمزینه تازه، قبلی را باطل می‌کند. رمزینه و پیوند را از کانال خصوصی تحویل دهید. ورود با رمز دانشکده همچنان ممکن است.
- **نشست‌ها.** «نشست فعال» ورود معتبر را می‌شمارد. «متصل» یعنی آن نشست اکنون WebSocket دارد. چند ورود در مرورگرهای مختلف جداگانه شمرده می‌شوند. «خروج نشست» و «خروج همه نشست‌ها» دسترسی جاری را پایان می‌دهند و پیوند یا رمز را تغییر نمی‌دهند. «ابطال پیوند» جلوی ورود دوباره با همان پیوند را می‌گیرد. تغییر رمز یا غیرفعال‌کردن دانشکده هم دعوت و هم نشست‌های آن را باطل می‌کند.
- **منشی.** صفحه `staff` را با رمز یا رمزینه باز کنید. پس از ورود، راهنمای «افزودن به صفحه اصلی» ظاهر می‌شود. در iOS از منوی اشتراک Safari و در Android از منوی Chrome یا دکمه نصب استفاده کنید. راهنما دوباره از پنل قابل بازکردن است. میانبر صفحه ورود یا پنل آنلاین را باز می‌کند. پس از قطع اتصال، برای انجام تغییر منتظر بازگشت نشان اتصال بمانید.
- **نمایشگر.** نشانی پایه را در مرورگر تمام‌صفحه کنید. رنگ‌های پیش‌فرض تلویزیون نارنجی برای فراخوان، آبی برای ارائه و خاکستری با خط تیره برای حالت آماده‌اند. نوبتی که منشی غایب اعلام کرده تا فراخوان بعدی با ظاهر فراخوان دیده می‌شود. در قطعی، آخرین وضعیت باقی می‌ماند و پیام در گوشه پایین راست نمایش داده می‌شود.
- **ثبت حضور.** منشی پس از هر فراخوان یکی از «وارد شد» یا «حضور نیافت» را انتخاب می‌کند. شماره ثابت می‌ماند تا منشی «نوبت بعدی» را بزند و تأیید کند. «بازگشت به عقب» وضعیت قبلی را برمی‌گرداند.
- **رنگ‌های نمایش.** مدیر پیش‌نمایش چهار رنگ را در «تنظیمات نمایش» بررسی و ذخیره می‌کند. بازنشانی، رنگ‌های پیش‌فرض را در فرم می‌گذارد. برای اعمال آن‌ها «ذخیرهٔ رنگ‌ها» را بزنید.

- **خروجی.** از «خروجی رمزها» و رمز فعلی مدیر استفاده کنید. PDF فارسی راست‌به‌چپ و XLSX شامل دانشکده‌های فعال و غیرفعال‌اند. مقدار دقیق نویسه‌های خارج از قلم PDF در XLSX قابل دریافت است. خروجی را در دسترس محدود نگه دارید و پس از مصرف حذف کنید. رخداد ساخت دعوت، نمایش رمز، خروجی و ابطال نشست در SQLite بدون متن رمز یا دعوت ثبت می‌شود.

## ارتقا و بازیابی کلیدها

- قبل از تغییر نسخه، bundle و digest فعلی، پراکسی و نسخه پشتیبان معتبر دیتابیس را حفظ کنید. در همان Compose project از digest نسخه جدید استفاده کنید و `docker compose pull` و `docker compose up -d --wait` را اجرا کنید.
- اولین اجرای نسخه جدید migration را انجام می‌دهد. محل ارائهٔ دانشکده‌های موجود خالی می‌ماند و اطلاعات صف، نشست و دعوت حفظ می‌شوند. رمزهای قدیمی به صورت hash معتبر می‌مانند و می‌توان با آن‌ها وارد شد. برای نمایش و خروجی هر رمز قدیمی، مدیر باید آن را از «تغییر رمز دانشکده» دوباره صادر کند. تغییر رمز، دعوت‌ها و نشست‌های قدیمی آن دانشکده را پایان می‌دهد.
- `STAFF_LOOKUP_KEY` برای جست‌وجوی رمز و digest دعوت و `FACULTY_PASSWORD_ENCRYPTION_KEY` برای بازیابی رمزهای تازه است. هر دو باید دقیقاً با کلیدهای همان نسخه پشتیبان سازگار باشند. یک کپی حفاظت‌شده از هر کلید را جدا از فایل دیتابیس نگه دارید. تغییر مقدار کلید در `.env` کافی نیست. در صورت ناهماهنگی برنامه متوقف می‌شود. برای بازیابی، کلید اصلی را از ذخیره امن برگردانید. از دست رفتن دائمی کلید رمزنگاری، بازیابی نسخه رمز‌شده را ناممکن می‌کند. برای تغییر کلید، بازپیچی کنترل‌شده ciphertextها با کلید اصلی یا صدور دوباره رمزها در یک دیتابیس بازیابی‌شده ضروری است. تغییر کلید را در محیط جداگانه آزمایش کنید.

### ایمیج تأییدشدهٔ شاخه

پس از موفقیت آزمون‌ها روی شاخهٔ `codex/i2p-queue`، آرشیو ایمیج `linux/amd64` و فایل‌های Compose و پراکسی در Artifact اجرای GitHub Actions قرار می‌گیرند. پس از دانلود و استخراج بسته:

```sh
sha256sum -c SHA256SUMS
docker load -i i2p-queue-linux-amd64.tar.gz
```

برای نصب تازه، `.env.example` را به `.env` کپی کنید و تنظیمات محیط را کامل کنید. برای ارتقا، ابتدا پشتیبان بگیرید و فقط مقدار `QUEUE_IMAGE` را از نمونهٔ بسته در فایل `.env` موجود به‌روز کنید. تنظیمات و volume موجود را حفظ کنید. سرویس را با `docker compose up -d --wait --pull never` راه‌اندازی کنید.

### تحلیل غیبت

در پشتیبان SQLite، جدول `queue_events` همهٔ تغییرات نوبت را نگه می‌دارد. پنل مدیر ۱۰۰ رخداد اخیر را نمایش می‌دهد. برای بررسی همهٔ غیبت‌ها، این پرس‌وجو را روی نسخهٔ پشتیبان اجرا کنید:

```sql
SELECT e.faculty_id, COALESCE(e.faculty_name, f.name) AS faculty,
       e.after_number AS queue_number, e.actor, e.actor_session,
       datetime(e.created_at, 'unixepoch') AS recorded_utc,
       e.revision, e.operation_id
FROM queue_events e JOIN faculties f ON f.id = e.faculty_id
WHERE e.action = 'absent'
ORDER BY e.id;
```

برای دنبال‌کردن تغییرات بعدی همان دانشکده، همهٔ رخدادهای شناسهٔ آن را به ترتیب `id` ببینید. عملیات `undo` در ردیف جدا ثبت می‌شود. در نسخهٔ فعلی، غیبت با شمارهٔ نوبت و دانشکده قابل شناسایی است.

## پشتیبان‌گیری و بازگردانی

```sh
umask 077
mkdir -p backups
chmod 700 backups
backup_name="queue-$(date -u +%Y%m%dT%H%M%SZ).db"
docker compose exec -T queue i2p-queue backup "/data/$backup_name"
docker compose cp "queue:/data/$backup_name" "backups/$backup_name"
chmod 600 "backups/$backup_name"
sqlite3 "backups/$backup_name" 'PRAGMA integrity_check;'
```

نتیجه باید `ok` باشد. نسخه را روی ذخیره حفاظت‌شده خارج از میزبان نگه دارید و پس از تأیید، فایل اضافی را از volume حذف کنید. برای بازگردانی، ابتدا از وضعیت فعلی نسخه بگیرید. فایل تأییدشده را به `backups/verified.db` منتقل کنید و کلیدهای همان دیتابیس را در `.env` قرار دهید.

```sh
docker compose stop queue
docker compose cp backups/verified.db queue:/data/.restore.db
queue_container=$(docker compose ps -aq queue)
queue_volume=$(docker inspect "$queue_container" --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')
queue_image=$(docker inspect "$queue_container" --format '{{.Config.Image}}')
test -n "$queue_volume" && test -n "$queue_image"
docker run --rm --user 0:0 --network none --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
  -v "$queue_volume:/data" --entrypoint sh "$queue_image" -ec '
    test -s /data/.restore.db
    chown 10001:10001 /data/.restore.db
    chmod 600 /data/.restore.db
    rm -f /data/queue.db-wal /data/queue.db-shm
    mv /data/.restore.db /data/queue.db
  '
docker compose run --rm --no-deps queue revoke-access
docker compose up -d --wait
```

نشست‌ها و دعوت‌های نسخه پشتیبان دوباره معتبر نمی‌شوند. اگر رمزها پس از ثبت نسخه پشتیبان عوض شده بودند، پیش از اشتراک‌گذاری دوباره آن‌ها را بازبینی و در صورت نیاز تغییر دهید. داوطلبان برنامه را با شماره‌ها و وضعیت بازیابی‌شده بررسی کنند.

### بازگشت به نسخه پیشین

از bundle، فایل Compose و digest قبلی استفاده کنید. برای بازگشت به image طرح B با schema 3، نسخهٔ پشتیبان پیش از مهاجرت حضور و رنگ را برگردانید. برای schema 2 از پشتیبان پیش از مهاجرت محل ارائه استفاده کنید. برای `v1.0.0` نسخهٔ پشتیبان schema 1 و فرمان `revoke-sessions` را به کار ببرید. بازگردانی شمارنده‌ها را به زمان همان نسخه پشتیبان برمی‌گرداند. پس از health check، ورود و یک فراخوان آزمایشی را بررسی کنید.

### تغییر رمز مدیر

مقادیر تازه را موقتاً در `.env` بگذارید و اجرا کنید.

```sh
docker compose stop queue
docker compose run --rm --no-deps queue rotate-admin
docker compose up -d --wait
```

ورود مدیران قبلی پایان می‌یابد. پس از تأیید ورود تازه، متغیرهای موقت را خالی کنید و کانتینر را دوباره ایجاد کنید.
