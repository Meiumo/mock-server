package kafka

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/segmentio/kafka-go"
)

// Producer wraps kafka-go writer.
type Producer struct {
	writer *kafka.Writer
}

func NewProducer(brokers []string) (*Producer, error) {
	w := &kafka.Writer{
		Addr:         kafka.TCP(brokers...),
		Balancer:     &kafka.LeastBytes{},
		WriteTimeout: 5 * time.Second,
		// Auto-create topics (requires Kafka broker allow.auto.create.topics=true).
		AllowAutoTopicCreation: true,
	}
	return &Producer{writer: w}, nil
}

// Ping dials the first broker and immediately closes the connection.
// Returns an error if the broker is unreachable within the context deadline.
func (p *Producer) Ping(ctx context.Context) error {
	conn, err := kafka.DialContext(ctx, "tcp", p.writer.Addr.String())
	if err != nil {
		return fmt.Errorf("dial: %w", err)
	}
	return conn.Close()
}

// Publish sends a message to the given topic. msg must be JSON-serializable.
func (p *Producer) Publish(ctx context.Context, topic string, key string, msg any) error {
	data, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal: %w", err)
	}

	return p.writer.WriteMessages(ctx, kafka.Message{
		Topic: topic,
		Key:   []byte(key),
		Value: data,
		Time:  time.Now(),
	})
}

func (p *Producer) Close() {
	_ = p.writer.Close()
}
