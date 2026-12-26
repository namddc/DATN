# HanyuAI (汉语智学) — Website Hỗ trợ Học tiếng Trung Tích hợp AI

Sản phẩm Đồ án Tốt nghiệp CNTT — Kiến trúc **Client–Server 3 tầng** theo phong cách **Neo-Oriental Luminous Studio**.

## Công nghệ sử dụng
- **Frontend:** Vite + React + TypeScript + Tailwind CSS + Lucide Icons + `hanzi-writer` (đóng gói qua Nginx)
- **Backend:** Node.js + Express + TypeScript (tách 3 tầng: `controllers/` → `services/` → `repositories/` + `prisma/`)
- **Database:** PostgreSQL 16 + Prisma ORM
- **AI Integration:** OpenAI-compatible SDK kết nối **Qwen API** (`qwen-plus`, `qwen-vl-plus`) + Smart Fallback Engine
- **Deploy:** Docker Compose + Nginx Proxy + Cloudflare Tunnel

---

## 1. Chạy nhanh bằng Docker Compose (Khuyên dùng)

1. Tạo file `.env` từ mẫu:
   ```bash
   cp .env.example .env
   ```
   *(Điền `AI_API_KEY` của Qwen nếu đã có; nếu để trống hệ thống tự chạy chế độ Fallback thông minh để kiểm thử đầy đủ mọi chức năng.)*

2. Khởi chạy toàn bộ 3 container (`db`, `backend`, `frontend`):
   ```bash
   docker compose up -d --build
   ```
   Backend sẽ tự động chạy `prisma db push` và `seed` dữ liệu mẫu (12 tài khoản demo + từ vựng, ngữ pháp, bài tập HSK 1–3).

3. Truy cập website tại: `http://localhost:8080`

### Kết nối domain Cloudflare Tunnel
Trỏ Cloudflare Tunnel (`cloudflared`) tới `http://localhost:8080` (cổng của `frontend` Nginx). Nginx đã cấu hình sẵn `proxy_pass /api -> backend:4000` và `proxy_buffering off` cho AI Streaming SSE.

---

## 2. Chạy môi trường Dev cục bộ (không dùng Docker)

- Chuẩn bị sẵn PostgreSQL 16 và cập nhật `DATABASE_URL` trong `server/.env`.
- Backend:
  ```bash
  cd server
  npm install
  npx prisma db push
  npx tsx prisma/seed.ts
  npm run dev
  ```
- Frontend:
  ```bash
  cd client
  npm install
  npm run dev
  ```

---

## 3. Tài khoản thử nghiệm (Mật khẩu chung: `123456`)

| Vai trò | Email | Cấp độ | Ghi chú |
|---|---|---|---|
| **Admin** | `admin@hanyuai.vn` | Quản trị | Toàn quyền CMS Từ vựng, Đề HSK, Người dùng |
| **Học viên (Mới bắt đầu)** | `minhanh@ictu.edu.vn` | HSK 0 → HSK 1 | Lộ trình Pinyin & thanh điệu |
| **Học viên (HSK 2)** | `namnam281205@gmail.com` | HSK 2 → HSK 3 | Lộ trình câu chữ 把 & 了/过 |
| **Học viên (HSK 3)** | `hoanglong@gmail.com` | HSK 3 → HSK 4 | Lộ trình câu phức & nghe 1.25x |
| **8 Học viên khác** | `student01@hanyuai.vn` … `student08@hanyuai.vn` | HSK 1–3 | Phục vụ kiểm thử thống kê & quản trị |
