# Suroi Local Headless Multi-Bot Terminal Runner

Công cụ chạy **nhiều bot AI cùng lúc trên Terminal (không trình duyệt, không đồ họa WebGL/PixiJS)** kết nối trực tiếp vào server Suroi local (`/home/tung/suroi-master`), dùng chung **100% mã nguồn não AI (`src/ai/*`, `src/core/obstacles.js`, `src/ricochet/*`, `src/aim/autoFire.js`)** với extension trình duyệt.

> Runner chỉ cho phép kết nối tới **`localhost` / `127.0.0.1` / `::1`** để đảm bảo chỉ dùng cho server nội bộ & benchmark thuật toán.

---

## 1. Cài đặt 1 lần duy nhất

```bash
# Cài Bun runtime (nhẹ, chạy trực tiếp file TypeScript của Suroi)
curl -fsSL https://bun.sh/install | bash
source ~/.bashrc   # hoặc mở lại terminal

# Cài dependencies cho repo Suroi local
cd /home/tung/suroi-master
bun install
```

---

## 2. Khởi động Server Suroi Local

Mở terminal 1:
```bash
cd /home/tung/suroi-master
bun dev:server
```

*(Tuỳ chọn)* Nếu muốn mở **1 tab trình duyệt** để vào xem hoặc tự bắn cùng dàn bot, mở thêm terminal 2:
```bash
cd /home/tung/suroi-master
bun dev:client
```

---

## 3. Build AI dùng chung & Chạy dàn Bot

Mỗi lần sửa code AI trong `src/`, chạy lệnh build để cập nhật đồng thời cả Extension trình duyệt lẫn bản Terminal:

```bash
cd /home/tung/suroi_freefireaim_extension
python3 -B build.py
```

Sau đó khởi chạy 15 bot trên terminal:
```bash
bun headless/botRunner.ts --bots 15 --rejoin
```

### Các tùy chọn dòng lệnh (CLI Flags)
- `--bots <N>`: Số lượng bot chạy song song (mặc định `10`, tối đa `80`).
- `--rejoin`: Tự động vào ván mới ngay sau khi chết hoặc thắng trận (dùng để treo máy benchmark).
- `--mode <hybrid|melee|gun>`: Chế độ chiến đấu (`hybrid` mặc định, `melee` chỉ đánh cận chiến, `gun` chỉ bắn súng).
- `--prefix <tên>`: Tiền tố tên bot (mặc định `AI_Bot` → `AI_Bot_01`, `AI_Bot_02`, ...).
- `--server <url>`: URL HTTP server local (mặc định `http://127.0.0.1:8000`).
- `--port-offset <N>`: Offset port WebSocket game (mặc định `8001`).
- `--join-delay <ms>`: Thời gian giãn cách giữa mỗi bot khi join (mặc định `120`).
- `--no-tui`: Tắt bảng dashboard live, chỉ in log kết thúc từng ván.

---

## 4. Kiến trúc dùng chung với Extension

```text
src/ai/* + obstacles.js + hitboxes.js + intercept.js + ricochet/* + autoFire.js
   ├── python3 -B build.py ──▶ suroi_aim_assist.js        (Extension trình duyệt)
   ├── python3 -B build.py ──▶ suroi_aim_assist.user.js   (Userscript)
   └── python3 -B build.py ──▶ headless/ai_core_bundle.mjs (createBotAIInstance cho Terminal)
```

Chỉ cần sửa logic trong `src/` rồi chạy `python3 -B build.py`, cả bản Chrome extension và `headless/botRunner.ts` đều cập nhật cùng một thuật toán AI.
