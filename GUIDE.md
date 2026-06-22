# mock-server - руководство

Go-сервер для практики DevOps-стека: k8s, Docker, nginx, Traefik, Redis, Kafka. Сервер намеренно имитирует паттерны реального API с управляемыми сбоями. Всё что связано с контейнеризацией, оркестрацией и сетью ты настраиваешь сам.

## Что внутри

```
cmd/
  server/       точка входа HTTP-сервера
  loadgen/      нагрузочный инструмент (горутины, percentile-гистограмма)
internal/
  api/          handlers, маршруты, admin-контроль, seed-данные, generic store
  chaos/        runtime-изменяемое состояние инжекции сбоев
  config/       env-переменные
  infra/redis/  обёртка go-redis (lazy connect, без блокировки при старте)
  infra/kafka/  обёртка kafka-go
  metrics/      Prometheus-совместимый текстовый сборщик
  middleware/   request ID, logger, metrics, recover
spells/
  dev/          run, smoke
  load/         blast, spike, kafka-flood
  chaos/        set, reset
```

## Запуск

```bash
go run ./cmd/server
```

Сервер стартует без Redis и Kafka. Зависимые эндпоинты деградируют (503 / MISS-кеш), но сервер не падает.

### Переменные окружения

| Переменная | По умолчанию | Описание |
|---|---|---|
| `LISTEN_ADDR` | `:8080` | адрес и порт |
| `REDIS_ADDR` | `localhost:6379` | адрес Redis |
| `KAFKA_BROKERS` | `localhost:9092` | брокеры Kafka, через запятую |
| `FLAKY_RATE` | `0.3` | начальная вероятность сбоя `/api/v1/flaky` (0.0-1.0) |

```bash
LISTEN_ADDR=":9090" REDIS_ADDR="redis:6379" KAFKA_BROKERS="kafka:9092" go run ./cmd/server
```

## Seed-данные

При старте автоматически создаются 5 пользователей (`user-0001`...`user-0005`) и 10 заказов (`order-0001`...`order-0010`). Сразу есть с чем работать.

## Эндпоинты

### Probes

| Method | Path | Описание |
|---|---|---|
| GET | `/health` | liveness: всегда 200, не зависит от Redis/Kafka |
| GET | `/ready` | readiness: 503 если Redis или Kafka недоступны; заголовок `issues` с деталями |

`/ready` делает реальный `Ping` к Redis с таймаутом 500ms. Это намеренно медленно при недоступном Redis - хорошая практика для liveness/readiness probes в k8s.

### Users (CRUD, in-memory)

| Method | Path | Тело / Параметры | Ответ |
|---|---|---|---|
| GET | `/api/v1/users` | | 200, массив User; искусственная задержка 20-100ms |
| POST | `/api/v1/users` | `{"name":"...","email":"..."}` | 201 User; 422 если поля пусты |
| GET | `/api/v1/users/{id}` | | 200 User; 404 |
| DELETE | `/api/v1/users/{id}` | | 204; 404 |

### Orders (Redis cache + Kafka publish)

| Method | Path | Тело | Ответ |
|---|---|---|---|
| GET | `/api/v1/orders` | | 200, массив Order; `X-Cache: HIT/MISS`; проверяет circuit breaker |
| POST | `/api/v1/orders` | `{"user_id":"...","item":"...","amount":9.99}` | 201 Order; инвалидирует кеш; публикует event в Kafka |
| GET | `/api/v1/orders/{id}` | | 200 Order; `X-Cache: HIT/MISS`; 404 |

Когда circuit breaker открыт, GET-запросы к orders возвращают 503 с заголовком `X-Circuit-Breaker: open`.

### Events (Kafka)

| Method | Path | Тело | Ответ |
|---|---|---|---|
| POST | `/api/v1/events` | `{"topic":"my-topic","key":"val"}` | 200; 503 если Kafka недоступна или принудительно отключена |

Поле `topic` опционально, по умолчанию `"events"`.

### Chaos-эндпоинты

| Method | Path | Описание |
|---|---|---|
| GET | `/api/v1/slow` | задержка от `slow_min_ms` до `slow_max_ms` (по умолчанию 500-3000ms); умножается на `latency_multiplier` |
| GET | `/api/v1/flaky` | возвращает 500 с вероятностью `flaky_rate`; 200 иначе |
| GET | `/api/v1/throttled` | max 5 concurrent; при превышении 429 с `Retry-After: 1` |

### Metrics

| Method | Path | Описание |
|---|---|---|
| GET | `/metrics` | Prometheus-совместимый текст: счётчики по (method, path, status), средняя латентность |

### Admin

| Method | Path | Описание |
|---|---|---|
| GET | `/admin/chaos` | текущее состояние |
| POST | `/admin/chaos` | изменить параметры (см. ниже) |
| POST | `/admin/chaos/reset` | сброс к дефолтам |

#### POST /admin/chaos

Все поля опциональны. Незаданные не меняются.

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

| Поле | Тип | Описание |
|---|---|---|
| `flaky_rate` | float 0.0-1.0 | вероятность сбоя `/api/v1/flaky` |
| `latency_multiplier` | float | множитель всех искусственных задержек; 0 = без задержек, 2.0 = вдвое медленнее |
| `slow_min_ms` | int | минимальная задержка `/api/v1/slow` в ms |
| `slow_max_ms` | int | максимальная задержка `/api/v1/slow` в ms |
| `redis_down` | bool | true = handlers ведут себя как будто Redis упал (кеш не используется) |
| `kafka_down` | bool | true = `/api/v1/events` возвращает 503 без попытки publish |
| `circuit_breaker` | string | `"open"`, `"half-open"`, `"closed"` |
| `cb_open_seconds` | int | через сколько секунд CB переходит из open в half-open (авто) |

**Circuit breaker** работает только для GET `/api/v1/orders`:
- `closed`: нормальная работа
- `open`: все запросы получают 503; через `cb_open_seconds` автоматически переходит в `half-open`
- `half-open`: 50% запросов проходят, 50% получают 503

#### Дефолтное состояние chaos

```json
{
  "flaky_rate": 0.3,
  "slow_min_ms": 500,
  "slow_max_ms": 3000,
  "latency_multiplier": 1.0,
  "redis_down": false,
  "kafka_down": false,
  "circuit_breaker": "closed"
}
```

## Spells

### dev::run

Собирает и запускает сервер.

```bash
spell cast dev::run
spell cast dev::run --port 9090
spell cast dev::run --flaky_rate 0.8
spell cast dev::run --redis_addr "redis:6379" --kafka_brokers "kafka:9092"
```

| Параметр | Тип | По умолчанию | Описание |
|---|---|---|---|
| `port` | int | 8080 | порт сервера |
| `flaky_rate` | float | 0.3 | начальный flaky_rate |
| `redis_addr` | string | `localhost:6379` | адрес Redis |
| `kafka_brokers` | string | `localhost:9092` | адрес брокеров |

### dev::smoke

Быстрый smoke-тест: проходит по всем эндпоинтам, печатает OK/FAIL.

```bash
spell cast dev::smoke
spell cast dev::smoke --base_url "http://myserver:8080"
```

| Параметр | Тип | По умолчанию |
|---|---|---|
| `base_url` | string | `http://localhost:8080` |

### load::blast

Устойчивая нагрузка: N воркеров долбят сервер на протяжении заданного времени. В конце печатает p50/p90/p99 латентностей и RPS.

```bash
spell cast load::blast
spell cast load::blast --concurrency 50 --duration 60s --endpoint flaky
spell cast load::blast --concurrency 100 --duration 2m --endpoint orders
```

| Параметр | Тип | По умолчанию | Описание |
|---|---|---|---|
| `base_url` | string | `http://localhost:8080` | |
| `concurrency` | int | 20 | количество параллельных воркеров |
| `duration` | string | `30s` | длительность (формат Go: `30s`, `2m`, `1h`) |
| `endpoint` | enum | `mixed` | `users`, `orders`, `flaky`, `slow`, `throttled`, `mixed`, `mixed-crud` |

### load::spike

Нагрузочный spike: воркеры наращиваются постепенно до пика, затем держатся на пике. Хорошо симулирует вирусный трафик.

```bash
spell cast load::spike
spell cast load::spike --peak_concurrency 200 --ramp 10s --sustain 30s
```

| Параметр | Тип | По умолчанию | Описание |
|---|---|---|---|
| `base_url` | string | `http://localhost:8080` | |
| `peak_concurrency` | int | 50 | пиковое число воркеров |
| `ramp` | string | `5s` | время наращивания до пика |
| `sustain` | string | `15s` | время удержания на пике |

### load::compare-crud

Запускает два blast-прогона подряд с одинаковыми параметрами: сначала `mixed` (только GET), потом `mixed-crud` (60% GET / 20% POST user / 20% POST order). Показывает как write-contention на `sync.RWMutex` и инвалидация Redis-кэша влияют на p99.

```bash
spell cast load::compare-crud
spell cast load::compare-crud --concurrency 50 --duration 30s
```

| Параметр | Тип | По умолчанию | Описание |
|---|---|---|---|
| `base_url` | string | `http://localhost:8080` | |
| `concurrency` | int | 50 | параллельных воркеров |
| `duration` | string | `30s` | длительность каждого прогона |

### load::kafka-flood

Параллельно шлёт POST `/api/v1/events` заданное число раз. Стрессует Kafka-producer.

```bash
spell cast load::kafka-flood
spell cast load::kafka-flood --count 10000 --concurrency 50 --topic "stress-test"
```

| Параметр | Тип | По умолчанию | Описание |
|---|---|---|---|
| `base_url` | string | `http://localhost:8080` | |
| `count` | int | 1000 | общее число запросов |
| `concurrency` | int | 10 | параллельных воркеров |
| `topic` | string | `load-test` | Kafka-топик |

### chaos::set

Меняет параметры chaos без перезапуска сервера.

```bash
# Сделать flaky 100%
spell cast chaos::set --flaky_rate 1.0

# Замедлить всё в 5 раз
spell cast chaos::set --latency_multiplier 5.0

# Уронить Redis
spell cast chaos::set --redis_down true

# Открыть circuit breaker на 2 минуты
spell cast chaos::set --circuit_breaker open --cb_open_seconds 120

# Убрать искусственные задержки совсем
spell cast chaos::set --latency_multiplier 0.0
```

| Параметр | Тип | Описание |
|---|---|---|
| `base_url` | string | по умолчанию `http://localhost:8080` |
| `flaky_rate` | string | число 0.0-1.0 (строка чтобы 0.0 не был falsy) |
| `latency_multiplier` | string | множитель задержек |
| `slow_min_ms` | string | мин. задержка /slow |
| `slow_max_ms` | string | макс. задержка /slow |
| `redis_down` | string | `true` или `false` |
| `kafka_down` | string | `true` или `false` |
| `circuit_breaker` | string | `open`, `half-open`, `closed` |
| `cb_open_seconds` | int | 30 |

### chaos::reset

Сбрасывает всё к дефолтам.

```bash
spell cast chaos::reset
spell cast chaos::reset --base_url "http://myserver:8080"
```

## Известное поведение (не баги)

**Orders медленно без Redis.** Когда Redis недоступен, каждый запрос к `/api/v1/orders` ждёт таймаут dial (~400ms) прежде чем получить ошибку и упасть на in-memory store. Это честная деградация - именно то, что происходит в реальных системах без circuit breaker на клиенте.

**`/ready` медленный без Redis.** Probe делает реальный `Ping` с таймаутом 500ms. Это правильно для k8s: readiness probe должна проверять реальную готовность, а не просто то что процесс жив.

**Данные в памяти.** Users и Orders хранятся in-memory. После рестарта сервера seed-данные восстанавливаются, но созданные через API теряются. Это намеренно.
