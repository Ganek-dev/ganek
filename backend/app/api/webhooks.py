import uuid

from fastapi import APIRouter, HTTPException, status

from app.api.deps import AdminUser, DbSession, StaffCompany
from app.core.config import settings
from app.core.ratelimit import rate_limit
from app.schemas.webhooks import (
    DeliveryOut,
    WebhookEndpointCreate,
    WebhookEndpointCreated,
    WebhookEndpointOut,
)
from app.services import webhooks as webhooks_service

# admin + session only, like API keys: integrations cannot reconfigure themselves
router = APIRouter(prefix="/webhooks", tags=["webhooks"])


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook not found")


@router.get("", response_model=list[WebhookEndpointOut])
async def list_webhooks(
    db: DbSession, company: StaffCompany, _admin: AdminUser
) -> list[WebhookEndpointOut]:
    return [
        WebhookEndpointOut(
            **WebhookEndpointOut.model_validate(endpoint).model_dump(exclude={"last_delivery"}),
            last_delivery=DeliveryOut.model_validate(last) if last is not None else None,
        )
        for endpoint, last in await webhooks_service.list_endpoints(db, company)
    ]


@router.post("", response_model=WebhookEndpointCreated, status_code=status.HTTP_201_CREATED)
async def create_webhook(
    payload: WebhookEndpointCreate, db: DbSession, company: StaffCompany, admin: AdminUser
) -> WebhookEndpointCreated:
    endpoint, secret = await webhooks_service.create_endpoint(
        db, company, name=payload.name, url=payload.url, events=list(payload.events), actor=admin
    )
    return WebhookEndpointCreated(
        **WebhookEndpointOut.model_validate(endpoint).model_dump(), secret=secret
    )


@router.put("/{endpoint_id}", response_model=WebhookEndpointOut)
async def update_webhook(
    endpoint_id: uuid.UUID,
    payload: WebhookEndpointCreate,
    db: DbSession,
    company: StaffCompany,
    admin: AdminUser,
) -> WebhookEndpointOut:
    endpoint = await webhooks_service.update_endpoint(
        db,
        company,
        endpoint_id,
        name=payload.name,
        url=payload.url,
        events=list(payload.events),
        actor=admin,
    )
    if endpoint is None:
        raise _not_found()
    return WebhookEndpointOut.model_validate(endpoint)


@router.post("/{endpoint_id}/rotate-secret", response_model=WebhookEndpointCreated)
async def rotate_webhook_secret(
    endpoint_id: uuid.UUID, db: DbSession, company: StaffCompany, admin: AdminUser
) -> WebhookEndpointCreated:
    """A new signing secret, shown once; it signs every attempt from now on."""
    rotated = await webhooks_service.rotate_secret(db, company, endpoint_id, actor=admin)
    if rotated is None:
        raise _not_found()
    endpoint, secret = rotated
    return WebhookEndpointCreated(
        **WebhookEndpointOut.model_validate(endpoint).model_dump(), secret=secret
    )


@router.delete("/{endpoint_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_webhook(
    endpoint_id: uuid.UUID, db: DbSession, company: StaffCompany, admin: AdminUser
) -> None:
    if not await webhooks_service.delete_endpoint(db, company, endpoint_id, actor=admin):
        raise _not_found()


@router.post(
    "/{endpoint_id}/test", response_model=DeliveryOut, status_code=status.HTTP_202_ACCEPTED
)
async def test_webhook(
    endpoint_id: uuid.UUID, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> DeliveryOut:
    delivery = await webhooks_service.queue_test(db, company, endpoint_id)
    if delivery is None:
        raise _not_found()
    return DeliveryOut.model_validate(delivery)


@router.get("/{endpoint_id}/deliveries", response_model=list[DeliveryOut])
async def list_webhook_deliveries(
    endpoint_id: uuid.UUID, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> list[DeliveryOut]:
    rows = await webhooks_service.list_deliveries(db, company, endpoint_id)
    if rows is None:
        raise _not_found()
    return [DeliveryOut.model_validate(row) for row in rows]


@router.post(
    "/{endpoint_id}/deliveries/{delivery_id}/redeliver",
    response_model=DeliveryOut,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[rate_limit("redeliver", lambda: settings.rate_limit_redeliver_per_minute)],
)
async def redeliver_webhook_delivery(
    endpoint_id: uuid.UUID,
    delivery_id: uuid.UUID,
    db: DbSession,
    company: StaffCompany,
    _admin: AdminUser,
) -> DeliveryOut:
    """Send one past delivery again as a new delivery with the same data."""
    delivery = await webhooks_service.redeliver(db, company, endpoint_id, delivery_id)
    if delivery is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Delivery not found")
    return DeliveryOut.model_validate(delivery)
