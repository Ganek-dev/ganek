"""The instance serves no Swagger UI or ReDoc page: FastAPI's defaults load
their JS and CSS from cdn.jsdelivr.net, a third-party request the docs promise
never happens. The OpenAPI schema stays for client generators."""

from httpx import AsyncClient

from app.main import app


def test_no_cdn_docs_pages_configured() -> None:
    assert app.docs_url is None
    assert app.redoc_url is None
    assert app.openapi_url == "/api/openapi.json"


async def test_docs_pages_are_gone(client: AsyncClient) -> None:
    for path in ("/api/docs", "/docs", "/redoc", "/api/docs/oauth2-redirect"):
        resp = await client.get(path)
        assert resp.status_code == 404, path
        assert "cdn.jsdelivr.net" not in resp.text


async def test_openapi_schema_still_served(client: AsyncClient) -> None:
    resp = await client.get("/api/openapi.json")
    assert resp.status_code == 200
    assert resp.json()["info"]["title"] == "Ganek"
