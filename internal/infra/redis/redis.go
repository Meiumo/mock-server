package redis

import (
	"context"
	"encoding/json"
	"time"

	goredis "github.com/redis/go-redis/v9"
)

// silentLogger satisfies the goredis internal.Logging interface
// and discards all pool/connection noise.
type silentLogger struct{}

func (silentLogger) Printf(_ context.Context, _ string, _ ...any) {}

// Client wraps go-redis with a simpler interface for the handlers.
type Client struct {
	rdb *goredis.Client
}

// New creates a Redis client. It does NOT block on connection: the first
// real operation will fail fast if Redis is unreachable.
// Use Ping explicitly when you need an eager connectivity check.
func New(addr string) (*Client, error) {
	rdb := goredis.NewClient(&goredis.Options{
		Addr:            addr,
		DialTimeout:     300 * time.Millisecond,
		ReadTimeout:     300 * time.Millisecond,
		WriteTimeout:    300 * time.Millisecond,
		MaxRetries:      0,
		PoolSize:        10,
		MinIdleConns:    0,
		ConnMaxIdleTime: 30 * time.Second,
	})
	// Silence go-redis pool/connection noise; errors surface via op return values.
	goredis.SetLogger(silentLogger{})
	return &Client{rdb: rdb}, nil
}

// Ping checks connectivity. Called by /ready, not by New.
func (c *Client) Ping(ctx context.Context) error {
	return c.rdb.Ping(ctx).Err()
}

// opTimeout caps any single Redis op so pool-level retries inside go-redis
// cannot block a handler for multiple seconds when the broker is unreachable.
const opTimeout = 400 * time.Millisecond

func withOp(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, opTimeout)
}

func (c *Client) Set(ctx context.Context, key string, value any, ttl time.Duration) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	ctx, cancel := withOp(ctx)
	defer cancel()
	return c.rdb.Set(ctx, key, data, ttl).Err()
}

func (c *Client) Get(ctx context.Context, key string, dest any) error {
	ctx, cancel := withOp(ctx)
	defer cancel()
	data, err := c.rdb.Get(ctx, key).Bytes()
	if err != nil {
		return err
	}
	return json.Unmarshal(data, dest)
}

func (c *Client) Del(ctx context.Context, key string) error {
	ctx, cancel := withOp(ctx)
	defer cancel()
	return c.rdb.Del(ctx, key).Err()
}

func (c *Client) Incr(ctx context.Context, key string) (int64, error) {
	ctx, cancel := withOp(ctx)
	defer cancel()
	return c.rdb.Incr(ctx, key).Result()
}

// IsNil returns true if the error is a redis "key not found" error.
func IsNil(err error) bool {
	return err == goredis.Nil
}
