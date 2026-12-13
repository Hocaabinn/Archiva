package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config holds runtime configuration for the Archiva Go backend service.
type Config struct {
	Port              string
	SupabaseURL       string
	ServiceRoleKey    string
	CronSecret        string
	AllowedOrigin     string
	WorkerConcurrency int
}

// Load reads configuration from environment variables with sensible defaults.
func Load() (Config, error) {
	supabaseURL := strings.TrimRight(firstNonEmpty(
		os.Getenv("SUPABASE_URL"),
		os.Getenv("NEXT_PUBLIC_SUPABASE_URL"),
	), "/")
	serviceKey := os.Getenv("SUPABASE_SERVICE_ROLE_KEY")

	if supabaseURL == "" || serviceKey == "" {
		return Config{}, fmt.Errorf("SUPABASE_URL (atau NEXT_PUBLIC_SUPABASE_URL) dan SUPABASE_SERVICE_ROLE_KEY wajib diisi")
	}

	concurrency := 8
	if raw := os.Getenv("WORKER_CONCURRENCY"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 64 {
			concurrency = n
		}
	}

	return Config{
		Port:              firstNonEmpty(os.Getenv("PORT"), "8080"),
		SupabaseURL:       supabaseURL,
		ServiceRoleKey:    serviceKey,
		CronSecret:        os.Getenv("CRON_SECRET"),
		AllowedOrigin:     firstNonEmpty(os.Getenv("ALLOWED_ORIGIN"), "*"),
		WorkerConcurrency: concurrency,
	}, nil
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

