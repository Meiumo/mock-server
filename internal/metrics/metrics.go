// Package metrics wraps prometheus/client_golang and exposes all
// application-level counters, histograms, and gauges for this mock server.
package metrics

import (
	"net/http"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

// Metrics holds every Prometheus instrument used by the mock server.
// Create once with New() and inject via api.Deps.
type Metrics struct {
	reg *prometheus.Registry

	// HTTP layer
	RequestsTotal   *prometheus.CounterVec
	RequestDuration *prometheus.HistogramVec
	InFlightGauge   *prometheus.GaugeVec

	// Redis
	RedisOpsTotal *prometheus.CounterVec

	// Kafka
	KafkaPublishTotal *prometheus.CounterVec

	// Chaos / business
	FlakyHitsTotal      prometheus.Counter
	ThrottleRejectsTotal prometheus.Counter
	CircuitBreakerState *prometheus.GaugeVec
}

// New creates and registers all instruments on a dedicated registry.
// Go runtime and process metrics are included automatically.
func New() *Metrics {
	reg := prometheus.NewRegistry()

	// --- Go runtime + process (replaces prometheus.DefaultRegisterer) ---
	reg.MustRegister(
		collectors.NewGoCollector(),
		collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}),
	)

	// --- HTTP ---
	requestsTotal := prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "mock_requests_total",
		Help: "Total number of HTTP requests processed, partitioned by method, path and status code.",
	}, []string{"method", "path", "status"})

	requestDuration := prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "mock_request_duration_seconds",
		Help:    "HTTP request latency in seconds.",
		Buckets: prometheus.DefBuckets, // .005 .01 .025 .05 .1 .25 .5 1 2.5 5 10
	}, []string{"method", "path"})

	inFlightGauge := prometheus.NewGaugeVec(prometheus.GaugeOpts{
		Name: "mock_in_flight_requests",
		Help: "Number of HTTP requests currently being processed.",
	}, []string{"method", "path"})

	// --- Redis ---
	redisOpsTotal := prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "mock_redis_operations_total",
		Help: "Total Redis operations partitioned by operation type and outcome.",
	}, []string{"operation", "status"}) // status: ok | error | miss

	// --- Kafka ---
	kafkaPublishTotal := prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "mock_kafka_publishes_total",
		Help: "Total Kafka messages published, partitioned by topic and outcome.",
	}, []string{"topic", "status"}) // status: ok | error

	// --- Chaos / business ---
	flakyHitsTotal := prometheus.NewCounter(prometheus.CounterOpts{
		Name: "mock_flaky_hits_total",
		Help: "Number of times /api/v1/flaky returned a simulated 500 error.",
	})

	throttleRejectsTotal := prometheus.NewCounter(prometheus.CounterOpts{
		Name: "mock_throttle_rejections_total",
		Help: "Number of requests rejected by the /api/v1/throttled concurrency limiter (HTTP 429).",
	})

	// 1.0 = state is active, 0.0 = state is inactive.
	// Label values: "closed", "open", "half-open".
	circuitBreakerState := prometheus.NewGaugeVec(prometheus.GaugeOpts{
		Name: "mock_circuit_breaker_state",
		Help: "Current circuit breaker state. One label value is 1, the rest are 0.",
	}, []string{"state"})
	// Initialise all three states so Prometheus always sees them.
	circuitBreakerState.WithLabelValues("closed").Set(1)
	circuitBreakerState.WithLabelValues("open").Set(0)
	circuitBreakerState.WithLabelValues("half-open").Set(0)

	reg.MustRegister(
		requestsTotal,
		requestDuration,
		inFlightGauge,
		redisOpsTotal,
		kafkaPublishTotal,
		flakyHitsTotal,
		throttleRejectsTotal,
		circuitBreakerState,
	)

	return &Metrics{
		reg:                  reg,
		RequestsTotal:        requestsTotal,
		RequestDuration:      requestDuration,
		InFlightGauge:        inFlightGauge,
		RedisOpsTotal:        redisOpsTotal,
		KafkaPublishTotal:    kafkaPublishTotal,
		FlakyHitsTotal:       flakyHitsTotal,
		ThrottleRejectsTotal: throttleRejectsTotal,
		CircuitBreakerState:  circuitBreakerState,
	}
}

// IncRequest records a completed HTTP request.
// Kept for backward-compat with middleware.Metrics(); prefer the typed methods below.
func (m *Metrics) IncRequest(method, path, status string) {
	m.RequestsTotal.WithLabelValues(method, path, status).Inc()
}

// ObserveLatency records request duration in seconds.
func (m *Metrics) ObserveLatency(method, path string, seconds float64) {
	m.RequestDuration.WithLabelValues(method, path).Observe(seconds)
}

// InFlightInc / InFlightDec track concurrent in-flight requests.
func (m *Metrics) InFlightInc(method, path string) {
	m.InFlightGauge.WithLabelValues(method, path).Inc()
}
func (m *Metrics) InFlightDec(method, path string) {
	m.InFlightGauge.WithLabelValues(method, path).Dec()
}

// ObserveRedis records a Redis operation result.
// status must be one of: "ok", "miss", "error".
func (m *Metrics) ObserveRedis(operation, status string) {
	m.RedisOpsTotal.WithLabelValues(operation, status).Inc()
}

// ObserveKafka records a Kafka publish result.
// status must be one of: "ok", "error".
func (m *Metrics) ObserveKafka(topic, status string) {
	m.KafkaPublishTotal.WithLabelValues(topic, status).Inc()
}

// IncFlakyHit records one flaky-endpoint hit.
func (m *Metrics) IncFlakyHit() {
	m.FlakyHitsTotal.Inc()
}

// IncThrottleReject records one throttle rejection.
func (m *Metrics) IncThrottleReject() {
	m.ThrottleRejectsTotal.Inc()
}

// SetCBState updates the circuit-breaker state gauge.
// state must be one of: "closed", "open", "half-open".
func (m *Metrics) SetCBState(state string) {
	for _, s := range []string{"closed", "open", "half-open"} {
		if s == state {
			m.CircuitBreakerState.WithLabelValues(s).Set(1)
		} else {
			m.CircuitBreakerState.WithLabelValues(s).Set(0)
		}
	}
}

// Handler returns an HTTP handler that serves metrics in Prometheus text format.
func (m *Metrics) Handler() http.Handler {
	return promhttp.HandlerFor(m.reg, promhttp.HandlerOpts{
		EnableOpenMetrics: false,
	})
}
