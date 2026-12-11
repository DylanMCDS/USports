import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client() -> TestClient:
    from usports.api import app

    return TestClient(app)
