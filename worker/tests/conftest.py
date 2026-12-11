import pytest
from fastapi.testclient import TestClient


def pytest_configure(config):
    config.addinivalue_line("markers", "slow: corre el modelo real (necesita pesos y/o tests/assets/sample.mp4)")


@pytest.fixture
def client() -> TestClient:
    from usports.api import app

    return TestClient(app)
