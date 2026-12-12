"""Phát các quan sát chuyến bay MÔ PHỎNG (source=simulated) vào Kafka để demo streaming.
Mỗi lần chạy tạo --count chuyến mới (số hiệu theo --prefix), observed_at = bây giờ - --late-minutes."""
import argparse
import json
import os
import random
from datetime import datetime, timedelta, timezone

from kafka import KafkaProducer
from flight_schema import normalize_flight

CARRIERS = ["AA", "DL", "UA", "WN"]
AIRPORTS = ["JFK", "LAX", "ORD", "ATL", "DFW", "SFO", "SEA", "DEN"]
STATUSES = ["scheduled", "active", "landed", "landed", "cancelled", "diverted"]
DELAYS = [-5, 0, 5, 10, 20, 45, 70]


def iso(value):
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, default=20)
    parser.add_argument("--late-minutes", type=float, default=0.0)
    parser.add_argument("--prefix", default="S")
    parser.add_argument("--seed", type=int, default=None)
    args = parser.parse_args()

    rnd = random.Random(args.seed)
    now = datetime.now(timezone.utc)
    observed = iso(now - timedelta(minutes=args.late_minutes))
    date = now.date().isoformat()
    topic = os.environ.get("KAFKA_TOPIC", "flight-realtime")
    producer = KafkaProducer(
        bootstrap_servers=os.environ.get("KAFKA_BOOTSTRAP_SERVERS", "kafka:9092"),
        acks="all", retries=3,
        key_serializer=lambda k: k,
        value_serializer=lambda v: json.dumps(v, ensure_ascii=False).encode("utf-8"),
        request_timeout_ms=30000, max_block_ms=30000,
    )
    sent = 0
    try:
        for i in range(args.count):
            origin, dest = rnd.sample(AIRPORTS, 2)
            carrier = rnd.choice(CARRIERS)
            scheduled = iso(now - timedelta(minutes=args.late_minutes + rnd.randint(0, 120)))
            raw = {
                "flight_date": date,
                "flight_status": rnd.choice(STATUSES),
                "airline": {"iata": carrier, "name": "Simulated Airline " + carrier},
                "flight": {"iata": f"{carrier}{args.prefix}{i:03d}"},
                "departure": {"iata": origin, "scheduled": scheduled, "actual": None, "delay": rnd.choice(DELAYS)},
                "arrival": {"iata": dest, "scheduled": scheduled, "actual": None, "delay": None},
            }
            event = normalize_flight(raw, source="simulated", observed_at=observed)
            if event is None:
                continue
            producer.send(topic, key=event["flight_key"].encode("utf-8"), value=event).get(timeout=20)
            sent += 1
        producer.flush(timeout=20)
    finally:
        producer.close(timeout=20)
    print(f"SIM prefix={args.prefix} sent={sent} observed_at={observed} late_minutes={args.late_minutes}")


if __name__ == "__main__":
    main()