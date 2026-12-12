"""AviationStack polling with bounded pagination and sanitized errors."""
import os
import requests


class ApiRequestError(RuntimeError):
    def __init__(self, message, *, fatal=False):
        super().__init__(message)
        self.fatal = fatal


def fetch_flights(*, max_pages=1, before_request=None):
    key = os.environ.get('AVIATIONSTACK_API_KEY', '').strip()
    if not key or key == 'replace_with_your_access_key':
        raise ApiRequestError('Missing AVIATIONSTACK_API_KEY in .env', fatal=True)
    if not 1 <= max_pages <= 100:
        raise ValueError('max_pages must be between 1 and 100')
    url = os.environ.get('AVIATIONSTACK_URL', 'https://api.aviationstack.com/v1/flights')
    params = {'access_key': key, 'limit': max(1, min(int(os.environ.get('AVIATIONSTACK_LIMIT', '25')), 100)), 'offset': 0}
    origin = os.environ.get('AVIATIONSTACK_DEP_IATA', 'JFK').strip().upper()
    if origin:
        params['dep_iata'] = origin
    records, pages, total = [], 0, None
    for _ in range(max_pages):
        if before_request:
            before_request()  # reserve before network I/O; failed attempts count conservatively
        status = None
        try:
            response = requests.get(url, params=dict(params), timeout=(10, 30), allow_redirects=False)
            status = response.status_code
            if 300 <= status < 400:
                raise ApiRequestError('API redirect refused; check the HTTPS AviationStack URL', fatal=True)
            response.raise_for_status()
            payload = response.json()
        except requests.RequestException as exc:
            raise ApiRequestError(f'API request failed ({type(exc).__name__}, HTTP {locals().get("status", "unknown")}); check account/network/plan',
                                  fatal=locals().get('status') in (400, 401, 403, 404, 429)) from None
        except ValueError:
            raise ApiRequestError('API returned invalid JSON') from None
        if not isinstance(payload, dict):
            raise ApiRequestError('API returned a non-object JSON payload')
        if payload.get('error'):
            # Provider error text and URLs may contain credentials: only report a known code.
            error = payload['error']
            code = error.get('code') if isinstance(error, dict) else None
            allowed = {'usage_limit_reached', 'rate_limit_reached', 'invalid_access_key', 'missing_access_key',
                       'inactive_user', 'function_access_restricted', 'invalid_api_function', 'https_access_restricted'}
            safe_code = code if code in allowed else 'provider_error'
            raise ApiRequestError(f'AviationStack error ({safe_code}); check account/quota/key', fatal=True)
        data = payload.get('data')
        if not isinstance(data, list):
            raise ApiRequestError('API data is not a list')
        pagination = payload.get('pagination') or {}
        if not isinstance(pagination, dict):
            raise ApiRequestError('API pagination is invalid')
        total = pagination.get('total')
        if type(total) is not int or total < 0:
            total = None
        pages += 1
        records.extend(data)
        params['offset'] += len(data)
        if not data or (total is not None and params['offset'] >= total):
            break
        if total is None and len(data) < params['limit']:
            break
    return records, {'total': total, 'fetched_pages': pages, 'offset': 0,
                     'partial': total is None or len(records) < total, 'departure_iata': origin or 'ALL',
                     'page_limit': params['limit']}
