import os
import time
from collections import defaultdict, deque

from clerk_backend_api import Clerk
from clerk_backend_api.security import AuthenticateRequestOptions
from fastapi import Depends, HTTPException, Request

clerk = Clerk(bearer_auth=os.getenv("CLERK_SECRET_KEY"))


async def require_auth(request: Request) -> dict:
    """Verify the Clerk session JWT; return its claims (sub = user id)."""
    state = await clerk.authenticate_request_async(
        request,
        AuthenticateRequestOptions(
            secret_key=os.getenv("CLERK_SECRET_KEY"),
            authorized_parties=[os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")],
        ),
    )
    if not state.is_signed_in:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return state.payload or {}


async def chat_owner(user: dict = Depends(require_auth)) -> str:
    user_id = user.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user_id


# ponytail: per-process memory, so N workers allow N x the limit; move to Redis when the API scales out.
_hits: defaultdict[tuple[str, str], deque[float]] = defaultdict(deque)


def throttle(bucket: str, per_minute: int):
    """Dependency capping one user's calls to a costly bucket (LLM, voice) in a sliding minute."""

    async def check(user_id: str = Depends(chat_owner)) -> None:
        now = time.monotonic()
        hits = _hits[(bucket, user_id)]
        while hits and now - hits[0] > 60:
            hits.popleft()
        if len(hits) >= per_minute:
            raise HTTPException(status_code=429, detail="Too many requests, slow down", headers={"Retry-After": "60"})
        hits.append(now)

    return check
