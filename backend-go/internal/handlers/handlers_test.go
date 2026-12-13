package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"archiva-backend/internal/supabase"
)

func TestHealth(t *testing.T) {
	srv := &Server{WorkerConcurrency: 8}
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()

	srv.Health(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if body["status"] != "ok" || body["service"] != "archiva-backend-go" {
		t.Fatalf("unexpected health body: %+v", body)
	}
}

func TestCronKadaluarsaRejectsUnauthorized(t *testing.T) {
	sb := supabase.NewClient("http://127.0.0.1:1", "dummy-key")
	srv := &Server{SB: sb, CronSecret: "secret-123", WorkerConcurrency: 4}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/cron/kadaluarsa", nil)
	rec := httptest.NewRecorder()
	srv.CronKadaluarsa(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rec.Code)
	}
}

func TestLaporanRingkasanAndExportCSVWithMockSupabase(t *testing.T) {
	mockSB := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/auth/v1/user":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"user-1","email":"staff@sig.id"}`))
		case strings.HasPrefix(r.URL.Path, "/rest/v1/profiles"):
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"user-1","role":"staff"}]`))
		case strings.HasPrefix(r.URL.Path, "/rest/v1/dokumen"):
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[
				{"id":"d1","kode_arsip":"2025_2000_150001_190001","nomor_ppl":"150001","judul":"Invoice A","status":"aktif","jumlah_halaman":12,"tanggal_dokumen":"2025-01-10","lokasi_saat_ini":"Rak 01","created_at":"2025-01-10T00:00:00Z"},
				{"id":"d2","kode_arsip":"2022_2000_150002_190002","nomor_ppl":"150002","judul":"Invoice B","status":"inaktif","jumlah_halaman":8,"tanggal_dokumen":"2022-01-10","lokasi_saat_ini":"Gudang Inaktif","created_at":"2022-01-10T00:00:00Z"}
			]`))
		case strings.HasPrefix(r.URL.Path, "/rest/v1/boks"):
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`[{"id":"b1","nomor_boks":"01","status":"Aktif"},{"id":"b2","nomor_boks":"02","status":"Penuh"}]`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockSB.Close()

	srv := &Server{
		SB:                supabase.NewClient(mockSB.URL, "service-key"),
		WorkerConcurrency: 4,
	}

	// 1. Test JSON Ringkasan
	req := httptest.NewRequest(http.MethodGet, "/api/v1/laporan/ringkasan", nil)
	req.Header.Set("Authorization", "Bearer valid-jwt")
	rec := httptest.NewRecorder()
	srv.LaporanRingkasan(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var summary map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &summary); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if summary["total_dokumen"] != float64(2) || summary["total_lembar"] != float64(20) || summary["boks_penuh"] != float64(1) {
		t.Fatalf("unexpected summary: %+v", summary)
	}

	// 2. Test CSV Export
	csvReq := httptest.NewRequest(http.MethodGet, "/api/v1/laporan/export-csv", nil)
	csvReq.Header.Set("Authorization", "Bearer valid-jwt")
	csvRec := httptest.NewRecorder()
	srv.LaporanExportCSV(csvRec, csvReq)

	if csvRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for csv, got %d", csvRec.Code)
	}
	csvBody := csvRec.Body.String()
	if !strings.Contains(csvBody, "2025_2000_150001_190001") || !strings.Contains(csvBody, "Invoice B") {
		t.Fatalf("unexpected csv content: %s", csvBody)
	}
}

