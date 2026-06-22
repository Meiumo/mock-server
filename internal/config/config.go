package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	ListenAddr   string
	RedisAddr    string
	KafkaBrokers []string
	// FlakyRate is the probability [0.0, 1.0] that /api/v1/flaky returns 500.
	FlakyRate float64
}

func Load() Config {
	return Config{
		ListenAddr:   getenv("LISTEN_ADDR", ":8080"),
		RedisAddr:    getenv("REDIS_ADDR", "localhost:6379"),
		KafkaBrokers: strings.Split(getenv("KAFKA_BROKERS", "localhost:9092"), ","),
		FlakyRate:    getfloat("FLAKY_RATE", 0.3),
	}
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getfloat(key string, fallback float64) float64 {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		return fallback
	}
	return f
}
