# Archiva Go Backend Worker & API (`backend-go`)

Service Golang pendamping untuk Next.js + Supabase guna menangani proses batch dan agregasi berat secara paralel (menggunakan *goroutine worker pool*) tanpa dependensi eksternal.

## Endpoint Tersedia

| Method | Path | Fungsi | Otorisasi |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Cek status service & uptime | Publik |
| `POST` | `/api/v1/cron/kadaluarsa` | Cron retensi harian: peringatan `H-90/H-30/H-7` & pindah paralel `arsip-aktif` → `arsip-inaktif` | `Bearer <CRON_SECRET>` atau JWT `superadmin`/`pic_inaktif` |
| `POST` | `/api/v1/dokumen/hapus-massal` | Hapus paralel file Storage & baris DB dengan alasan audit | JWT `superadmin` |
| `GET` | `/api/v1/laporan/ringkasan` | Agregasi paralel jumlah dokumen, lembar, dan kapasitas boks | JWT user terautentikasi |
| `GET` | `/api/v1/laporan/export-csv` | Streaming CSV UTF-8 BOM siap buka di Excel | JWT user terautentikasi |

## Menjalankan Secara Lokal

Pastikan variabel lingkungan dari `.env.local` tersedia:

```bash
cd backend-go
export NEXT_PUBLIC_SUPABASE_URL="https://<project-ref>.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
export CRON_SECRET="<cron-secret>"
export PORT=8080
go run ./cmd/server
```

## Build & Jalankan via Docker

```bash
docker build -t archiva-backend-go ./backend-go
docker run --rm -p 8080:8080 --env-file .env.local archiva-backend-go
```

