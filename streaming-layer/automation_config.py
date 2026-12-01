"""Strict local controls; no API key is stored in the automation configuration."""
import json
from pathlib import Path

DEFAULTS = {'enabled': False, 'interval_seconds': 43200,
            'monthly_request_limit': 0, 'resume_token': 0}


def read_config(path):
    value = json.loads(Path(path).read_text(encoding='utf-8-sig'))
    if not isinstance(value, dict) or set(value) - set(DEFAULTS):
        raise ValueError('Unknown automation settings')
    result = {**DEFAULTS, **value}
    if type(result['enabled']) is not bool:
        raise ValueError('enabled must be a JSON boolean')
    for name in ('interval_seconds', 'monthly_request_limit', 'resume_token'):
        if type(result[name]) is not int:
            raise ValueError(name + ' must be an integer')
    if not 60 <= result['interval_seconds'] <= 2678400:
        raise ValueError('interval_seconds must be between 60 and 2678400')
    if not 0 <= result['monthly_request_limit'] <= 1000000 or result['resume_token'] < 0:
        raise ValueError('Invalid request budget/resume token')
    if result['enabled'] and result['monthly_request_limit'] < 1:
        raise ValueError('Set a positive monthly_request_limit before enabling collection')
    return result
