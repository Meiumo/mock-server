// loadgen is a configurable HTTP load generator for mock-server.
// It runs a fixed number of workers for a given duration and prints
// a latency histogram + summary at the end.
//
// Usage:
//
//	loadgen -base http://localhost:8080 -mode blast -concurrency 20 -duration 30s
//	loadgen -base http://localhost:8080 -mode blast -endpoint mixed-crud -concurrency 20 -duration 30s
//	loadgen -base http://localhost:8080 -mode spike -peak 50 -ramp 5s -sustain 15s
//	loadgen -base http://localhost:8080 -mode kafka-flood -count 1000 -concurrency 10
package main

import (
	"bytes"
	"context"
	"flag"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

// --- CLI flags --------------------------------------------------------------

var (
	flagBase        = flag.String("base", "http://localhost:8080", "server base URL")
	flagMode        = flag.String("mode", "blast", "blast | spike | kafka-flood")
	flagConcurrency = flag.Int("concurrency", 20, "number of concurrent workers")
	flagDuration    = flag.Duration("duration", 30*time.Second, "test duration (blast mode)")
	flagPeak        = flag.Int("peak", 50, "peak concurrency (spike mode)")
	flagRamp        = flag.Duration("ramp", 5*time.Second, "ramp-up duration (spike mode)")
	flagSustain     = flag.Duration("sustain", 15*time.Second, "sustain duration after ramp (spike mode)")
	flagCount       = flag.Int("count", 1000, "total requests (kafka-flood mode)")
	flagTopic       = flag.String("topic", "load-test", "Kafka topic (kafka-flood mode)")
	flagEndpoint    = flag.String("endpoint", "mixed", "users|orders|flaky|slow|throttled|mixed|mixed-crud")
)

// --- result collection ------------------------------------------------------

type result struct {
	latency time.Duration
	status  int
	err     bool
}

type collector struct {
	mu      sync.Mutex
	results []result
	ok      atomic.Int64
	fail    atomic.Int64
}

func (c *collector) record(r result) {
	c.mu.Lock()
	c.results = append(c.results, r)
	c.mu.Unlock()
	if r.err || r.status >= 500 {
		c.fail.Add(1)
	} else {
		c.ok.Add(1)
	}
}

func (c *collector) print(elapsed time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()

	total := int64(len(c.results))
	if total == 0 {
		fmt.Println("no results")
		return
	}

	latencies := make([]float64, 0, total)
	for _, r := range c.results {
		latencies = append(latencies, float64(r.latency.Milliseconds()))
	}
	sort.Float64s(latencies)

	pct := func(p float64) float64 {
		idx := int(float64(total)*p/100) - 1
		if idx < 0 {
			idx = 0
		}
		return latencies[idx]
	}

	rps := float64(total) / elapsed.Seconds()

	fmt.Printf("\n=== Load test results ===\n")
	fmt.Printf("  duration:    %s\n", elapsed.Round(time.Millisecond))
	fmt.Printf("  total:       %d\n", total)
	fmt.Printf("  ok:          %d\n", c.ok.Load())
	fmt.Printf("  fail:        %d\n", c.fail.Load())
	fmt.Printf("  rps:         %.1f\n", rps)
	fmt.Printf("  latency p50: %.0f ms\n", pct(50))
	fmt.Printf("  latency p90: %.0f ms\n", pct(90))
	fmt.Printf("  latency p99: %.0f ms\n", pct(99))
	fmt.Printf("  latency max: %.0f ms\n", latencies[total-1])
}

// --- HTTP client ------------------------------------------------------------

var httpClient = &http.Client{
	Timeout: 10 * time.Second,
	Transport: &http.Transport{
		MaxIdleConnsPerHost: 256,
		IdleConnTimeout:     30 * time.Second,
	},
}

func doGET(ctx context.Context, url string) result {
	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return result{err: true, latency: time.Since(start)}
	}
	resp, err := httpClient.Do(req)
	lat := time.Since(start)
	if err != nil {
		return result{err: true, latency: lat}
	}
	resp.Body.Close()
	return result{status: resp.StatusCode, latency: lat}
}

func doPOST(ctx context.Context, url string, body []byte) result {
	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return result{err: true, latency: time.Since(start)}
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpClient.Do(req)
	lat := time.Since(start)
	if err != nil {
		return result{err: true, latency: lat}
	}
	resp.Body.Close()
	return result{status: resp.StatusCode, latency: lat}
}

// --- endpoint picker --------------------------------------------------------

var endpoints = map[string]string{
	"users":     "/api/v1/users",
	"orders":    "/api/v1/orders",
	"flaky":     "/api/v1/flaky",
	"slow":      "/api/v1/slow",
	"throttled": "/api/v1/throttled",
}

var mixedKeys = []string{"users", "orders", "flaky", "throttled"}

func pickURL(base, mode string) string {
	if mode != "mixed" && mode != "mixed-crud" {
		if path, ok := endpoints[mode]; ok {
			return base + path
		}
	}
	return base + endpoints[mixedKeys[rand.IntN(len(mixedKeys))]]
}

// action represents a single HTTP operation (GET or POST with body).
type action struct {
	method string
	url    string
	body   []byte // nil = no body
}

// randomNames for seeding POST payloads.
var (
	firstNames = []string{"Alice", "Bob", "Carol", "Dave", "Eve", "Frank", "Grace", "Hank"}
	itemNames  = []string{"Widget", "Gadget", "Doohickey", "Thingamajig", "Gizmo", "Contraption"}
)

func pickAction(base, endpoint string) action {
	// mixed-crud: 60% GET, 20% POST user, 20% POST order
	if endpoint == "mixed-crud" {
		r := rand.Float64()
		switch {
		case r < 0.60:
			return action{method: "GET", url: base + endpoints[mixedKeys[rand.IntN(len(mixedKeys))]]}
		case r < 0.80:
			name := firstNames[rand.IntN(len(firstNames))]
			body := fmt.Appendf(nil, `{"name":%q,"email":%q}`,
				name, fmt.Sprintf("%s%d@loadtest.local", name, rand.IntN(9999)))
			return action{method: "POST", url: base + "/api/v1/users", body: body}
		default:
			item := itemNames[rand.IntN(len(itemNames))]
			body := fmt.Appendf(nil, `{"user_id":%q,"item":%q,"amount":%.2f}`,
				fmt.Sprintf("%016x", rand.Uint64()), item, rand.Float64()*200)
			return action{method: "POST", url: base + "/api/v1/orders", body: body}
		}
	}
	// plain GET for all other endpoint values
	return action{method: "GET", url: pickURL(base, endpoint)}
}

func doAction(ctx context.Context, a action) result {
	if a.method == "POST" {
		return doPOST(ctx, a.url, a.body)
	}
	return doGET(ctx, a.url)
}

// --- modes ------------------------------------------------------------------

func runBlast(ctx context.Context, col *collector) {
	var wg sync.WaitGroup
	for i := 0; i < *flagConcurrency; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-ctx.Done():
					return
				default:
					col.record(doAction(ctx, pickAction(*flagBase, *flagEndpoint)))
				}
			}
		}()
	}
	wg.Wait()
}

func runSpike(ctx context.Context, col *collector) {
	// Phase 1: ramp up one goroutine per second until peak.
	stepDur := time.Second
	steps := int(flagRamp.Seconds())
	if steps < 1 {
		steps = 1
	}
	perStep := *flagPeak / steps
	if perStep < 1 {
		perStep = 1
	}

	var wg sync.WaitGroup
	workerCtx, workerCancel := context.WithCancel(ctx)
	defer workerCancel()

	addWorkers := func(n int) {
		for i := 0; i < n; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for {
					select {
					case <-workerCtx.Done():
						return
					default:
						col.record(doAction(workerCtx, pickAction(*flagBase, *flagEndpoint)))
					}
				}
			}()
		}
	}

	current := 0
	fmt.Printf("Ramping: 0 -> %d workers over %s\n", *flagPeak, *flagRamp)
	ticker := time.NewTicker(stepDur)
	defer ticker.Stop()

ramp:
	for {
		select {
		case <-ctx.Done():
			workerCancel()
			wg.Wait()
			return
		case <-ticker.C:
			add := perStep
			if current+add > *flagPeak {
				add = *flagPeak - current
			}
			current += add
			addWorkers(add)
			fmt.Printf("  workers: %d\n", current)
			if current >= *flagPeak {
				break ramp
			}
		}
	}

	// Phase 2: sustain at peak.
	fmt.Printf("Sustaining %d workers for %s\n", current, *flagSustain)
	select {
	case <-ctx.Done():
	case <-time.After(*flagSustain):
	}

	workerCancel()
	wg.Wait()
}

func runKafkaFlood(ctx context.Context, col *collector) {
	url := *flagBase + "/api/v1/events"
	fmt.Printf("Flooding %s (%d requests, %d workers, topic=%s)...\n",
		url, *flagCount, *flagConcurrency, *flagTopic)

	sem := make(chan struct{}, *flagConcurrency)
	var wg sync.WaitGroup

	for i := 0; i < *flagCount; i++ {
		select {
		case <-ctx.Done():
			wg.Wait()
			return
		case sem <- struct{}{}:
		}

		wg.Add(1)
		seq := i
		go func() {
			defer func() { <-sem; wg.Done() }()
			body := fmt.Appendf(nil,
				`{"topic":%q,"seq":%d,"ts":%d}`,
				*flagTopic, seq, time.Now().UnixNano(),
			)
			col.record(doPOST(ctx, url, body))
		}()
	}
	wg.Wait()
}

// --- main -------------------------------------------------------------------

func main() {
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	col := &collector{}
	start := time.Now()

	fmt.Printf("mode=%s  base=%s  concurrency=%d\n", *flagMode, *flagBase, *flagConcurrency)

	switch *flagMode {
	case "blast":
		tctx, cancel := context.WithTimeout(ctx, *flagDuration)
		defer cancel()
		fmt.Printf("Blasting for %s, endpoint=%s...\n", *flagDuration, *flagEndpoint)
		runBlast(tctx, col)

	case "spike":
		runSpike(ctx, col)

	case "kafka-flood":
		runKafkaFlood(ctx, col)

	default:
		fmt.Fprintf(os.Stderr, "unknown mode: %s (want blast|spike|kafka-flood)\n", *flagMode)
		os.Exit(1)
	}

	col.print(time.Since(start))
}
