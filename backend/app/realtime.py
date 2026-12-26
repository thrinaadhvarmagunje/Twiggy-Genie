"""
Real-time WebSocket + Redis Pub/Sub Hub for Twiggy Genie.

- Maintains persistent multiplexed WebSocket connections per `user_id` (`/ws/orders`).
- When `REDIS_URL` is configured, publishes events to Redis Pub/Sub so separate
  Celery workers and multi-replica FastAPI instances broadcast straight to phones!
- Gracefully falls back to instant in-process fan-out when `REDIS_URL` is unset
  (zero-config compatibility on single-instance deployments like Render free tier).
"""

import asyncio
import json
import logging
from collections import defaultdict
from typing import Any, Dict, Optional, Set

from fastapi import WebSocket

from .config import get_settings


logger = logging.getLogger("twiggy_realtime")


class RealtimeHub:
    def __init__(self) -> None:
        self._user_sockets: Dict[str, Set[WebSocket]] = defaultdict(set)
        self._redis_task: Optional[asyncio.Task] = None
        self._redis_pub = None

    @property
    def redis_enabled(self) -> bool:
        return bool(get_settings().redis_url.strip())

    def _get_redis_client(self):
        if not self.redis_enabled:
            return None
        if self._redis_pub is None:
            try:
                import redis  # type: ignore

                self._redis_pub = redis.Redis.from_url(
                    get_settings().redis_url.strip(),
                    decode_responses=True,
                    socket_connect_timeout=2,
                )
            except Exception as exc:
                logger.warning("Redis client init failed, falling back to in-process bus: %s", exc)
                self._redis_pub = None
        return self._redis_pub

    async def connect(self, user_id: str, ws: WebSocket) -> None:
        await ws.accept()
        self._user_sockets[user_id].add(ws)
        logger.debug("WS connected for user=%s (active=%d)", user_id, len(self._user_sockets[user_id]))

    def disconnect(self, user_id: str, ws: WebSocket) -> None:
        conns = self._user_sockets.get(user_id)
        if conns and ws in conns:
            conns.remove(ws)
        if conns is not None and not conns:
            self._user_sockets.pop(user_id, None)

    async def send_to_user_local(self, user_id: str, message: Dict[str, Any]) -> None:
        conns = list(self._user_sockets.get(user_id, ()))
        if not conns:
            return
        raw = json.dumps(message)
        stale: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_text(raw)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(user_id, ws)

    def publish_sync_redis(self, user_id: str, message: Dict[str, Any]) -> bool:
        """Publish to Redis Pub/Sub synchronously (safe inside Celery workers!)."""
        client = self._get_redis_client()
        if not client:
            return False
        try:
            channel = f"twiggy:orders:user:{user_id}"
            client.publish(channel, json.dumps({"user_id": user_id, "payload": message}))
            return True
        except Exception as exc:
            logger.warning("Redis publish failed: %s", exc)
            return False

    async def publish_order_event(self, user_id: str, payload: Dict[str, Any]) -> None:
        event_msg = {"type": "order_status", "data": payload}
        # Always fan out locally immediately for sub-10ms delivery on single-node deployments
        await self.send_to_user_local(user_id, event_msg)
        # Also broadcast across Redis Pub/Sub for multi-worker / Celery setups
        if self.redis_enabled:
            self.publish_sync_redis(user_id, event_msg)
        # Also send native Web Push notification (for closed / backgrounded phones!)
        try:
            from .push_service import is_web_push_configured, send_push_to_user

            if is_web_push_configured():
                asyncio.get_running_loop().run_in_executor(None, send_push_to_user, user_id, payload)
        except Exception as exc:
            logger.warning("Web Push dispatch error: %s", exc)

    async def start_redis_listener(self) -> None:
        if not self.redis_enabled:
            return
        if self._redis_task and not self._redis_task.done():
            return
        try:
            loop = asyncio.get_running_loop()
            self._redis_task = loop.create_task(self._redis_subscribe_loop())
        except RuntimeError:
            pass

    async def _redis_subscribe_loop(self) -> None:
        try:
            import redis.asyncio as aioredis  # type: ignore

            r = aioredis.from_url(get_settings().redis_url.strip(), decode_responses=True)
            pubsub = r.pubsub()
            await pubsub.psubscribe("twiggy:orders:user:*")
            logger.info("Subscribed to Redis Pub/Sub channel twiggy:orders:user:*")
            async for msg in pubsub.listen():
                if msg.get("type") != "pmessage":
                    continue
                try:
                    data = json.loads(msg["data"])
                    uid = data.get("user_id")
                    payload = data.get("payload")
                    if uid and payload:
                        await self.send_to_user_local(uid, payload)
                except Exception:
                    continue
        except asyncio.CancelledError:
            return
        except Exception as exc:
            logger.warning("Redis async listener stopped: %s", exc)

    async def stop(self) -> None:
        if self._redis_task and not self._redis_task.done():
            self._redis_task.cancel()


hub = RealtimeHub()
