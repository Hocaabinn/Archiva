package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"archiva-backend/internal/config"
	"archiva-backend/internal/handlers"
	"archiva-backend/internal/supabase"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg, err := config.Load()
	if err != nil {
		slog.Error("konfigurasi tidak valid", "error", err)
		os.Exit(1)
	}

	sb := supabase.NewClient(cfg.SupabaseURL, cfg.ServiceRoleKey)
	srvHandler := &handlers.Server{
		SB:                sb,
		CronSecret:        cfg.CronSecret,
		WorkerConcurrency: cfg.WorkerConcurrency,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/health", srvHandler.Health)
	mux.HandleFunc("/api/v1/cron/kadaluarsa", srvHandler.CronKadaluarsa)
	mux.HandleFunc("/api/v1/dokumen/hapus-massal", srvHandler.HapusMassal)
	mux.HandleFunc("/api/v1/laporan/ringkasan", srvHandler.LaporanRingkasan)
	mux.HandleFunc("/api/v1/laporan/export-csv", srvHandler.LaporanExportCSV)

	handler := withCORS(cfg.AllowedOrigin, withLogging(mux))

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		slog.Info("archiva-backend-go berjalan", "port", cfg.Port, "worker_concurrency", cfg.WorkerConcurrency)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("server berhenti dengan error", "error", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	slog.Info("mematikan server secara graceful...")
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		slog.Error("gagal shutdown graceful", "error", err)
	}
}

func withCORS(allowedOrigin string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", allowedOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		slog.Info("request", "method", r.Method, "path", r.URL.Path, "duration_ms", time.Since(start).Milliseconds())
	})
}

