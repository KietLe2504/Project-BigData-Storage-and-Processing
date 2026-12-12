"""OpenAPI is the source of truth for web/src/api-schema.d.ts."""
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Filters(BaseModel):
    model_config = ConfigDict(extra='forbid')
    years: str = Field('', max_length=100, pattern=r'^[0-9,]*$')
    months: str = Field('', max_length=40, pattern=r'^[0-9,]*$')
    carrier: str = Field('', max_length=300, pattern=r'^[A-Za-z0-9,-]*$')
    origin: str = Field('', max_length=300, pattern=r'^[A-Za-z0-9,-]*$')
    dest: str = Field('', max_length=300, pattern=r'^[A-Za-z0-9,-]*$')
    grain: str = Field('', max_length=40, pattern=r'^[a-z_]*$')
    metric: Literal['flights', 'delay15_rate', 'cancel_rate', 'otp_operated',
                    'avg_arr_delay_net', 'reliability_score', 'delayed15', 'cancelled', 'sum_dep_delay'] = 'flights'
    minimum: int = Field(1, ge=1, le=100000000)
    top: int = Field(150, ge=1, le=1000)
    kind: Literal['carriers', 'airports'] = 'carriers'
    code: str = Field('', max_length=16, pattern=r'^[A-Za-z0-9-]*$')
    peer: str = Field('', max_length=16, pattern=r'^[A-Za-z0-9-]*$')
    direction: Literal['both', 'outbound', 'inbound'] = 'both'
    var: Literal['arr', 'dep'] = 'arr'
    population: Literal['all', 'late'] = 'all'
    q: str = Field('', max_length=100)
    sort: str = Field('', max_length=40, pattern=r'^[A-Za-z0-9_]*$')
    order: Literal['asc', 'desc'] = 'desc'
    page: int = Field(1, ge=1, le=100000)
    page_size: int = Field(50, ge=1, le=1000)


class StreamFilters(BaseModel):
    model_config = ConfigDict(extra='forbid')
    source: Literal['aviationstack', 'simulated'] = 'aviationstack'
    pipeline: str = Field(..., min_length=1, max_length=160)
    scope: Literal['all', 'carrier', 'origin', 'dest', 'carrier_origin', 'carrier_dest',
                   'origin_dest', 'carrier_origin_dest'] = 'all'
    hours: int = Field(24, ge=0, le=8760)
    start: datetime | None = None
    end: datetime | None = None
    window: datetime | None = None
    carrier: str = Field('', max_length=300, pattern=r'^[A-Za-z0-9,-]*$')
    origin: str = Field('', max_length=300, pattern=r'^[A-Za-z0-9,-]*$')
    dest: str = Field('', max_length=300, pattern=r'^[A-Za-z0-9,-]*$')
    limit: int = Field(20000, ge=1, le=50000)
    q: str = Field('', max_length=100)
    sort: str = Field('', max_length=40, pattern=r'^[A-Za-z0-9_]*$')
    order: Literal['asc', 'desc'] = 'desc'
    page: int = Field(1, ge=1, le=100000)
    page_size: int = Field(50, ge=1, le=1000)


class Ingestion(BaseModel):
    source: str | None = None
    pipeline: str | None = None
    state: str = 'unknown'
    overdue: bool = False
    updated_at: str | None = None
    last_success_at: str | None = None
    next_poll_at: str | None = None
    interval_seconds: int | None = None
    requests_used: int | None = None
    session_request_budget: int | None = None
    stop_reason: str | None = None
    has_error: bool = False
    runtime_mode: Literal['daemon'] | None = None
    pause_reason: str | None = None
    budget_scope: Literal['project_month_utc'] | None = None
    budget_period: str | None = None


class Meta(BaseModel):
    snapshot_id: str | None = None
    source: str = 'bts'
    pipeline: str | None = None
    scope: str | None = None
    fetched_at: str
    latest_ingested_at: str | None = None
    window_start: str | None = None
    window_end: str | None = None
    count: int = 0
    read: int = 0
    invalid: int = 0
    truncated: bool = False
    page: int = 1
    page_size: int = 50
    warnings: list[str] = Field(default_factory=list)


class Dataset(BaseModel):
    rows: list[dict[str, Any]] = Field(default_factory=list)
    totals: dict[str, Any] = Field(default_factory=dict)
    series: list[dict[str, Any]] = Field(default_factory=list)
    yearly: list[dict[str, Any]] = Field(default_factory=list)
    comparison: list[dict[str, Any]] = Field(default_factory=list)
    share: list[dict[str, Any]] = Field(default_factory=list)
    rankings: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)
    catalog: list[dict[str, Any]] = Field(default_factory=list)
    windows: list[dict[str, Any]] = Field(default_factory=list)
    map_nodes: list[dict[str, Any]] = Field(default_factory=list)
    map_edges: list[dict[str, Any]] = Field(default_factory=list)
    options: dict[str, list[str]] = Field(default_factory=dict)
    capabilities: dict[str, list[str]] = Field(default_factory=dict)
    coverage: dict[str, Any] = Field(default_factory=dict)
    profile: dict[str, Any] = Field(default_factory=dict)
    details: dict[str, Any] = Field(default_factory=dict)
    ingestion: Ingestion | None = None


class Envelope(BaseModel):
    data: Dataset
    meta: Meta
