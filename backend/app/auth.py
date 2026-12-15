import os

from clerk_backend_api import Clerk
from clerk_backend_api.security import AuthenticateRequestOptions
from fastapi import HTTPException, Request

clerk = Clerk(bearer_auth=os.getenv("CLERK_SECRET_KEY"))


async def require_auth(request: Request) -> dict:
    """Verify the Clerk session JWT; return its claims (sub = user id)."""
    state = await clerk.authenticate_request_async(
        request, AuthenticateRequestOptions(secret_key=os.getenv("CLERK_SECRET_KEY"))
    )
    if not state.is_signed_in:
        raise HTTPException(status_code=401, detail=state.message or "Not authenticated")
    return state.payload or {}
