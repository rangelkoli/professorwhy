import pytest

from app import auth


@pytest.fixture(autouse=True)
def fresh_rate_limits():
    auth._hits.clear()
    yield
    auth._hits.clear()
