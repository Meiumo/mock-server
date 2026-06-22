package api

import (
	"log/slog"
	"net/http"

	"github.com/romangolovachev/mock-server/internal/chaos"
	"github.com/romangolovachev/mock-server/internal/infra/kafka"
	"github.com/romangolovachev/mock-server/internal/infra/redis"
	"github.com/romangolovachev/mock-server/internal/metrics"
)

// Deps holds all dependencies injected into handlers.
type Deps struct {
	Redis   *redis.Client
	Kafka   *kafka.Producer
	Metrics *metrics.Metrics
	Chaos   *chaos.State
	Logger  *slog.Logger
}

// Register mounts all routes onto the given mux.
func Register(mux *http.ServeMux, d Deps) {
	h := &handlers{Deps: d}
	h.seed()
	h.registerAdmin(mux)

	// Probes
	mux.HandleFunc("GET /health", h.health)
	mux.HandleFunc("GET /ready", h.ready)

	// Metrics
	mux.Handle("GET /metrics", d.Metrics.Handler())

	// Users
	mux.HandleFunc("GET /api/v1/users", h.listUsers)
	mux.HandleFunc("POST /api/v1/users", h.createUser)
	mux.HandleFunc("GET /api/v1/users/{id}", h.getUser)
	mux.HandleFunc("DELETE /api/v1/users/{id}", h.deleteUser)

	// Orders (uses Redis for caching)
	mux.HandleFunc("GET /api/v1/orders", h.listOrders)
	mux.HandleFunc("POST /api/v1/orders", h.createOrder)
	mux.HandleFunc("GET /api/v1/orders/{id}", h.getOrder)

	// Events (publishes to Kafka)
	mux.HandleFunc("POST /api/v1/events", h.publishEvent)

	// Chaos endpoints
	mux.HandleFunc("GET /api/v1/slow", h.slow)
	mux.HandleFunc("GET /api/v1/flaky", h.flaky)

	// Rate limit demo
	mux.HandleFunc("GET /api/v1/throttled", h.throttled)
}
