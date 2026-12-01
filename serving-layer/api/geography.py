"""Airport-to-state mapping from the versioned OurAirports reference."""
import csv
from functools import lru_cache
from pathlib import Path

@lru_cache(maxsize=1)
def airport_states():
    path = Path(__file__).resolve().parents[1]/'assets/airport_details.csv'
    with path.open(encoding='utf-8-sig', newline='') as file:
        return {r['code']: r['region'][3:] for r in csv.DictReader(file) if r['region'].startswith('US-')}
