# ministory

Ứng dụng ghi và phát lại phiên cho landing page, dùng Cloudflare Workers, D1, rrweb và giao diện tiếng Việt. Dữ liệu vận hành bắt đầu từ cơ sở dữ liệu trống. Tài nguyên của một cài đặt ministory độc lập với hệ thống replay hiện có.

## Chạy trên máy

Cần Node.js 22.13 trở lên, npm và Chromium nếu chạy kiểm thử trình duyệt.

```sh
npm ci
cat > .dev.vars <<VARS
ADMIN_PASSWORD=$(openssl rand -hex 20)
SESSION_SECRET=$(openssl rand -hex 32)
VARS
npx wrangler d1 migrations apply ministory --local
npm run dev
```

Mở `http://localhost:8787` và đăng nhập bằng `ADMIN_PASSWORD` trong `.dev.vars`. Hai giá trị trong file phải giữ riêng và khác giá trị triển khai. Mật khẩu cần ít nhất 16 ký tự, khóa ký phiên cần ít nhất 32 ký tự. Đăng nhập hết hạn sau 12 giờ. Đổi `SESSION_SECRET` để thu hồi toàn bộ cookie đang còn hiệu lực.

## Triển khai trên Cloudflare

1. Xác thực Wrangler bằng `npx wrangler login` trên tài khoản được phép tạo Worker và D1. Để giữ gói miễn phí, kiểm tra tài khoản và hạn mức trước khi chuyển lưu lượng.
2. Chạy `npx wrangler d1 create ministory`. Chép UUID trả về vào trường `database_id` trong `wrangler.toml`. Giữ tên Worker riêng với ứng dụng cũ. Nếu tài khoản đã có một Worker tên `ministory`, chọn tên triển khai riêng trước khi chạy lệnh bên dưới.
3. Áp dụng migration bằng `npx wrangler d1 migrations apply ministory --remote`.
4. Cài secrets mới bằng `npx wrangler secret put ADMIN_PASSWORD` và `npx wrangler secret put SESSION_SECRET`. Wrangler có thể đề nghị tạo Worker nếu chưa tồn tại. Dùng bí mật ngẫu nhiên từ trình quản lý mật khẩu.
5. Chạy `npm run deploy`. Mở URL `workers.dev` do Wrangler in ra. Đăng nhập, thêm một landing page thử nghiệm có origin riêng, ghi một phiên và kiểm tra có thể xem lại trước khi gắn mã vào landing page đang chạy quảng cáo.
6. Nếu dùng CI, đặt thông tin xác thực Cloudflare trong secrets của CI, giới hạn quyền vào phạm vi triển khai cần thiết và chạy migration trước khi phát hành ứng dụng. Không đưa `.dev.vars` vào Git.

## Gắn tracking

Trong **Website**, thêm origin chính xác, bao gồm giao thức và cổng nếu có. Mỗi tên miền hoặc subdomain có mã riêng. Dashboard hiển thị hostname tự động sau khi nhận dữ liệu hợp lệ. Ô tên hiển thị cho phép đặt tên dễ nhớ. Traffic từ origin chưa cấp quyền bị từ chối.

Sao chép mã trên dashboard và dán trước `</head>` của landing page. Ví dụ cấu trúc:

```html
<script async src="https://MINISTORY_HOST/tracker.js"
        data-key="MÃ_RIÊNG_CỦA_WEBSITE"
        data-campaign-keys="adset,campaign_id,@path"></script>
```

Chiến dịch ưu tiên `utm_campaign`, sau đó `camp`, rồi các khóa tùy chỉnh theo thứ tự cấu hình. Thêm `@path` nếu cần dùng đoạn cuối của đường dẫn làm chiến dịch. Nguồn ưu tiên `utm_source`, sau đó hostname của trang giới thiệu nếu trình duyệt gửi. Trang có CSP cần cấp quyền cho origin ministory trong cả `script-src` và `connect-src`.

Nếu chờ người dùng đồng ý qua trình quản lý quyền riêng tư, thêm `data-consent="manual"` và gọi `window.ministory.start()` sau khi script đã tải và người dùng đã đồng ý. Gọi `window.ministory.stop()` để dừng ghi. Tracker tôn trọng DNT và Global Privacy Control. Có thể thêm `data-ministory-private` cho cả khối nội dung cần che.

### Tín hiệu form

Tracker nhận biết chỉnh sửa trường, bấm nút gửi và sự kiện submit chuẩn. Với nút tự xử lý không thuộc form, gọi `window.ministory?.formSubmitted()` trong handler. Tích hợp hai tín hiệu kết quả vào callback đang xử lý phản hồi máy chủ:

```js
// Sau khi backend xác nhận đã nhận và lưu form:
window.ministory?.formSuccess();

// Sau khi backend trả kết quả từ chối hoặc callback xác nhận gửi thất bại:
window.ministory?.formFailure();
```

Các hàm chỉ cần gọi tại điểm xác nhận, không truyền payload, số điện thoại hay mã đơn. Chúng không thay đổi cách form gửi dữ liệu. Nếu một phiên có nhiều lần thử, cả trạng thái thành công và thất bại có thể cùng xuất hiện. Các lần thử xem được theo thứ tự trên timeline.

## Vận hành

- Dashboard cập nhật mỗi 5 giây. Tracker gửi từng phần khi có đủ sự kiện hoặc theo nhịp tối đa khoảng 25 giây khi tab hoạt động. Phiên ngừng gửi heartbeat quá 90 giây được xem là đã thoát. Một phiên tương ứng một lần tải trang, kể cả khi khách mở trang khác cùng website.
- Địa lý dùng tỉnh hoặc thành phố ước tính do Cloudflare cung cấp. Địa chỉ IP gốc không được lưu trong D1 và chỉ được dùng tức thời làm khóa giới hạn request.
- Gói sự kiện được lọc phía trình duyệt và Worker, nén gzip rồi ghi vào D1 cùng metadata. Bản ghi chỉ tải theo từng phần cần phát. D1 giữ bản ghi và chỉ mục trong cùng giao dịch, giúp xóa bản ghi và các phần replay đồng thời. Chọn D1 cho bản triển khai nhỏ để không cần bật R2. Dung lượng trên dashboard là tổng dữ liệu replay đã nén.
- Replay ghi chữ trên trang và nội dung trường form thông thường. Recorder loại trừ vùng `data-ministory-private`, trường mật khẩu, trường thanh toán có `autocomplete="cc-…"`, trường OTP, iframe, video và canvas. Ảnh tĩnh cùng origin và ảnh qua Next Image có thể hiện trong replay, ảnh bên ngoài và nền CSS có thể khác. Chỉ cấp quyền dashboard cho người được xem dữ liệu khách.
- Cron thức dậy mỗi giờ UTC và chỉ thực thi một lần mỗi chu kỳ 48 giờ. Lịch hiển thị theo Việt Nam (GMT+7). Khi có tín hiệu rời trang, đồng hồ lưu trữ bắt đầu tại thời điểm Worker nhận tín hiệu. Nếu mất tín hiệu, mốc kết thúc là heartbeat cuối cộng 90 giây. Dữ liệu có thể được giữ gần 96 giờ tùy thời điểm kết thúc và lịch dọn.
- Khóa website là mã nhúng công khai. Kiểm tra Origin, mã website và giới hạn theo nguồn giảm gói giả mạo thông thường. Nếu bị gửi lưu lượng bất thường ở môi trường thật, kiểm tra nhật ký/quota Cloudflare và dùng rate limiting theo nhu cầu trên tài khoản. Cơ sở dữ liệu và các API đọc bản ghi chỉ dành cho quản trị viên.
- Nút xóa trong danh sách và trong màn hình phát lại yêu cầu xác nhận. Bộ lọc theo ngày dùng 00:00 đến hết ngày Việt Nam. Dữ liệu thử nghiệm chỉ nên đưa vào D1 local hoặc Worker thử nghiệm riêng.

## Kiểm thử

```sh
npm test
# Sau khi Worker local chạy tại 127.0.0.1:8787 với D1 thử nghiệm riêng:
node tests/browser.mjs
```

Bài thử Chromium tạo một landing tạm cổng 8917 và dùng mật khẩu từ `.dev.vars`. Bài thử xóa các phiên đã chọn ở cuối luồng, vì vậy hãy chạy trên cơ sở dữ liệu local dành riêng cho kiểm thử. Đặt biến `CHROMIUM` nếu Chromium nằm ngoài `/usr/bin/chromium`.

SDK Cloudflare tham khảo: https://developers.cloudflare.com/workers/wrangler/configuration/ và https://developers.cloudflare.com/workers/configuration/cron-triggers/.

## Import từ GitHub vào Vercel

Nhánh GitHub này có Vercel Functions và dùng Turso (libSQL) để lưu bền vững bản ghi. Tạo một database Turso riêng và xác nhận gói miễn phí trước khi triển khai. Dữ liệu của bản Cloudflare hiện có vẫn ở cơ sở dữ liệu của bản đó.

1. Tại Vercel, chọn **Add New → Project**, rồi **Import** repo ministory. Framework **Other**, thư mục gốc mặc định. Build và output đã có trong `vercel.json`.
2. Đặt các biến Production sau trực tiếp trong dashboard Vercel. Mọi giá trị bí mật phải lưu dưới dạng Sensitive.
   - `MINISTORY_DATABASE_URL` và `MINISTORY_DATABASE_AUTH_TOKEN` từ một database Turso cố định. Thêm thủ công vào Production bằng database đã chọn để giữ dữ liệu qua các lần deploy. Hai biến Turso do Marketplace cấp cho từng deployment chỉ dùng cho môi trường thử nghiệm.
   - `ADMIN_PASSWORD` do bạn chọn, tối thiểu 16 ký tự.
   - `SESSION_SECRET` và `CRON_SECRET` là hai khóa ngẫu nhiên khác nhau, ít nhất 32 ký tự.
3. Bật **Automatically expose System Environment Variables** trong phần Environment Variables. Build Production chạy migration tự động với hai biến Turso cố định. Có thể chạy migration thủ công bằng `node --env-file=.env.local scripts/migrate-vercel.mjs` nếu cần.
4. Redeploy bản mới nhất sau khi lưu biến môi trường, thử đăng nhập, thêm một website thử nghiệm và kiểm tra một phiên. Khi chuyển tracking của website thật, sao chép thẻ script từ dashboard Vercel để nó trỏ đúng domain mới.
5. Cron Vercel kiểm tra lúc 07:00 giờ Việt Nam mỗi ngày. Tác vụ dùng khóa `CRON_SECRET` và chỉ dọn một lần mỗi chu kỳ 48 giờ. Phiên đủ 48 giờ kể từ khi kết thúc mới đủ điều kiện xóa.
