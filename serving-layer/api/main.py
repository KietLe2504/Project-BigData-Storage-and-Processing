"""AERO read-only API. Sync PyMongo routes run in FastAPI's thread pool."""
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import csv
import io
import os
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pymongo import MongoClient
from pymongo.errors import PyMongoError

from api.models import Dataset, Envelope, Filters, StreamFilters
from api.service import historical, ingestion, metadata, now, response, streaming
from api.visualizations import visualizations, monitoring
from m5.config import Settings


@asynccontextmanager
async def lifespan(app):
    settings = Settings.from_env()
    app.state.client = MongoClient(settings.uri, tz_aware=True, serverSelectionTimeoutMS=3000,
                                   connectTimeoutMS=3000, socketTimeoutMS=15000, maxPoolSize=20)
    app.state.db = app.state.client[settings.database]
    yield
    app.state.client.close()


app = FastAPI(title='AERO Analytics API', version='1.0.0', lifespan=lifespan,
              description='Read-only historical KPI and source-separated M4 window serving. Never polls AviationStack.')
app.add_middleware(CORSMiddleware, allow_origins=os.environ.get('M5_CORS_ORIGINS', 'http://localhost:5173,http://localhost:3000').split(','),
                   allow_methods=['GET'], allow_headers=['Content-Type'], expose_headers=['X-Aero-Truncated', 'X-Aero-Rows'])


def database(request: Request):
    return request.app.state.db


@app.exception_handler(PyMongoError)
def mongo_error(request, error):
    return JSONResponse(status_code=503, content={'detail': 'Unable to connect to the data store. Check the MongoDB service.'})


@app.exception_handler(ValueError)
def input_error(request, error):
    return JSONResponse(status_code=422, content={'detail': str(error)[:200]})


@app.exception_handler(RequestValidationError)
def validation_error(request, error):
    # Do not echo raw inputs, credentials, paths or arbitrary query payloads.
    return JSONResponse(status_code=422, content={'detail': 'Invalid filters or unsupported parameters.',
        'fields': ['.'.join(map(str, e['loc'])) for e in error.errors()]})


@app.get('/api/v1/health')
def health():
    return {'status': 'ok', 'service': 'aero-api', 'version': '1.0.0'}


@app.get('/api/v1/ready')
def ready(request: Request):
    request.app.state.client.admin.command('ping')
    return {'status': 'ready'}


@app.get('/api/v1/metadata', response_model=Envelope)
def get_metadata(db=Depends(database)):
    return metadata(db)


@app.get('/api/v1/historical/{view}', response_model=Envelope)
def get_historical(view: Literal['overview', 'time', 'airlines', 'airports', 'routes', 'directory', 'distributions', 'status'],
                   filters: Annotated[Filters, Query()], db=Depends(database)):
    return historical(db, view, filters)


@app.get('/api/v1/streaming/catalog', response_model=Envelope)
def get_catalog(db=Depends(database)):
    result = metadata(db)
    return response({'catalog': result.data.catalog, 'ingestion': result.data.ingestion}, source='aviationstack')


@app.get('/api/v1/streaming/status', response_model=Envelope)
def get_ingestion():
    return response({'ingestion': ingestion()}, source='aviationstack')


@app.get('/api/v1/streaming/windows', response_model=Envelope)
def get_streaming(filters: Annotated[StreamFilters, Query()], db=Depends(database)):
    return streaming(db, filters)


def csv_response(result, name):
    rows = result.data.rows
    output = io.StringIO(newline='')
    fields = list(dict.fromkeys(k for row in rows for k in row))
    if fields:
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
    return Response(content=('\ufeff' + output.getvalue()).encode('utf-8'), media_type='text/csv; charset=utf-8', headers={
        'Content-Disposition': f'attachment; filename="{name}.csv"', 'X-Aero-Truncated': str(result.meta.truncated).lower(),
        'X-Aero-Rows': str(len(rows)), 'Cache-Control': 'no-store'})


@app.get('/api/v1/export/historical/{view}')
def export_historical(view: Literal['overview', 'time', 'airlines', 'airports', 'routes', 'directory', 'distributions', 'status'],
                      filters: Annotated[Filters, Query()], db=Depends(database)):
    return csv_response(historical(db, view, filters, export=True), f'aero_{view}')


@app.get('/api/v1/export/streaming')
def export_streaming(filters: Annotated[StreamFilters, Query()], db=Depends(database)):
    return csv_response(streaming(db, filters, export=True), 'aero_streaming')


@app.get('/api/v1/visualizations', response_model=Envelope)
def get_visualizations(year: int | None = Query(None, ge=1900, le=2200),
                       airport: str = Query('', max_length=16, pattern=r'^[A-Za-z0-9-]*$'),
                       var: Literal['arr', 'dep'] = 'arr', population: Literal['all', 'late'] = 'all',
                       db=Depends(database)):
    return visualizations(db, year, airport.upper(), var, population)


@app.get('/api/v1/visualizations/monitoring', response_model=Envelope)
def get_monitoring(db=Depends(database)):
    return response({'profile': {'monitoring': monitoring(db,None)}, 'ingestion': ingestion()})
