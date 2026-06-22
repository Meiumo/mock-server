# mock-server

Учебный Go-сервер для практики k8s, Docker, nginx, Traefik, Redis, Kafka.
Сервер даёт реальные паттерны API и управляемый chaos без внешних зависимостей в рантайме.

## Быстрый старт

```bash
spell cast dev::run
# или напрямую
go run ./cmd/server
```

## Переменные окружения

| Переменная | Default | Описание |
|---|---|---|
| `LISTEN_ADDR` | `:8080` | адрес и порт |
| `REDIS_ADDR` | `localhost:6379` | Redis, опционально |
| `KAFKA_BROKERS` | `localhost:9092` | Kafka, опционально |
| `FLAKY_RATE` | `0.3` | начальная вероятность сбоя `/api/v1/flaky` |

Сервер стартует без Redis и Kafka: эндпоинты деградируют с 503 вместо паники.

## Эндпоинты

### Probes

| Method | Path | Описание |
|---|---|---|
| GET | `/health` | liveness - всегда 200 |
| GET | `/ready` | readiness - 503 если Redis или Kafka недоступны |

### Users

| Method | Path | Описание |
|---|---|---|
| GET | `/api/v1/users` | список (20-100 ms искусственная задержка) |
| POST | `/api/v1/users` | создать `{"name":"...","email":"..."}` |
| GET | `/api/v1/users/{id}` | получить по ID |
| DELETE | `/api/v1/users/{id}` | удалить |

### Orders (Redis cache + Kafka publish)

| Method | Path | Описание |
|---|---|---|
| GET | `/api/v1/orders` | список; `X-Cache: HIT/MISS` |
| POST | `/api/v1/orders` | создать; инвалидирует кеш, публикует в Kafka |
| GET | `/api/v1/orders/{id}` | получить; проверяет circuit breaker |

### Events

| Method | Path | Описание |
|---|---|---|
| POST | `/api/v1/events` | опубликовать в Kafka `{"topic":"...","key":"val"}` |

### Chaos endpoints

| Method | Path | Описание |
|---|---|---|
| GET | `/api/v1/slow` | случайная задержка 500ms-3s |
| GET | `/api/v1/flaky` | возвращает 500 с вероятностью `flaky_rate` |
| GET | `/api/v1/throttled` | max 5 concurrent, остальные 429 |

### Metrics

| Method | Path | Описание |
|---|---|---|
| GET | `/metrics` | Prometheus-совместимый текст |

### Admin (chaos control)

| Method | Path | Описание |
|---|---|---|
| GET | `/admin/chaos` | текущее состояние chaos |
| POST | `/admin/chaos` | изменить параметры (см. ниже) |
| POST | `/admin/chaos/reset` | сбросить к дефолтам |

#### POST /admin/chaos - тело запроса

```json
{
  "flaky_rate": 0.8,
  "latency_multiplier": 2.0,
  "slow_min_ms": 100,
  "slow_max_ms": 500,
  "redis_down": true,
  "kafka_down": false,
  "circuit_breaker": "open",
  "cb_open_seconds": 30
}
```

Все поля опциональны. Незаданные не меняются.

`circuit_breaker` принимает `"open"`, `"half-open"`, `"closed"`. В состоянии `open` GET `/api/v1/orders` возвращает 503. Через `cb_open_seconds` секунд автоматически переходит в `half-open` (50% запросов проходят).

## Spells

```bash
# Запуск сервера
spell cast dev::run
spell cast dev::run --port 9090 --flaky_rate 0.5

# Smoke test
spell cast dev::smoke

# Нагрузка
spell cast load::blast --concurrency 50 --duration 60s --endpoint flaky
spell cast load::spike --peak_concurrency 100 --ramp 10s --sustain 30s
spell cast load::kafka-flood --count 5000 --concurrency 20

# Chaos
spell cast chaos::set --flaky_rate 1.0
spell cast chaos::set --redis_down true
spell cast chaos::set --circuit_breaker open --cb_open_seconds 60
spell cast chaos::reset
```

## Структура

```
cmd/
  server/     - точка входа HTTP-сервера
  loadgen/    - нагрузочный инструмент (горутины + percentile-гистограмма)
internal/
  api/        - handlers, routes, admin, seed, generic store
  chaos/      - runtime-configurable failure injection state
  config/     - env-переменные
  infra/
    redis/    - обёртка go-redis
    kafka/    - обёртка kafka-go
  metrics/    - минимальный Prometheus-совместимый сборщик
  middleware/ - request ID, logger, metrics, recover
spells/
  dev/        - run, smoke
  load/       - blast, spike, kafka-flood
  chaos/      - set, reset
```
