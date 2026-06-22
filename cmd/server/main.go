package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/romangolovachev/mock-server/internal/api"
	"github.com/romangolovachev/mock-server/internal/chaos"
	"github.com/romangolovachev/mock-server/internal/config"
	"github.com/romangolovachev/mock-server/internal/infra/kafka"
	"github.com/romangolovachev/mock-server/internal/infra/redis"
	"github.com/romangolovachev/mock-server/internal/metrics"
	"github.com/romangolovachev/mock-server/internal/middleware"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelDebug,
	}))
	slog.SetDefault(logger)

	cfg := config.Load()

	redisClient, _ := redis.New(cfg.RedisAddr)

	kafkaProducer, err := kafka.NewProducer(cfg.KafkaBrokers)
	if err != nil {
		slog.Warn("kafka connect failed, events endpoint will return 503", "err", err)
	}

	chaosState := chaos.New()
	chaosState.SetFlakyRate(cfg.FlakyRate)

	met := metrics.New()

	mux := http.NewServeMux()
	api.Register(mux, api.Deps{
		Redis:   redisClient,
		Kafka:   kafkaProducer,
		Metrics: met,
		Chaos:   chaosState,
		Logger:  logger,
	})

	handler := middleware.Chain(
		mux,
		middleware.CORS(),
		middleware.RequestID(),
		middleware.Logger(logger),
		middleware.Metrics(met),
		middleware.Recover(logger),
	)

	srv := &http.Server{
		Addr:         cfg.ListenAddr,
		Handler:      handler,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		slog.Info("server starting", "addr", cfg.ListenAddr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Error("server error", "err", err)
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	sig := <-quit
	slog.Info("shutdown signal received", "signal", sig)

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		slog.Error("graceful shutdown failed", "err", err)
	}

	if kafkaProducer != nil {
		kafkaProducer.Close()
	}

	slog.Info("server stopped")
}
