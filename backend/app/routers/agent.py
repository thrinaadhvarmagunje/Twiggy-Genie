import uuid
from typing import Any, Dict, List

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..agent_py import run_genie_turn, stream_genie_sse
from ..database import get_db
from ..models import ChatMessage, User
from ..schemas import AgentChatRequest
from ..security import get_current_user


router = APIRouter(prefix="/api/agent", tags=["agent"])


def _extract_text(content: Any, parts: Any = None) -> str:
    if isinstance(content, str) and content.strip():
        return content.strip()
    if isinstance(content, list):
        texts = [p.get("text", "") for p in content if isinstance(p, dict) and p.get("type") == "text"]
        if texts:
            return " ".join(texts).strip()
    if isinstance(parts, list):
        texts = [p.get("text", "") for p in parts if isinstance(p, dict) and p.get("type") == "text"]
        if texts:
            return " ".join(texts).strip()
    return ""


@router.post("/chat")
async def agent_chat_stream(
    payload: AgentChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Streaming Genie chat endpoint with tool-call trace (G1) and live cart updates."""
    session_id = payload.session_id or f"sess_{user.id}"
    parsed_msgs: List[Dict[str, str]] = []
    for m in payload.messages:
        txt = _extract_text(m.content, m.parts)
        if txt:
            parsed_msgs.append({"role": m.role, "content": txt})

    latest_user = ""
    history: List[Dict[str, str]] = []
    if parsed_msgs:
        latest_user = parsed_msgs[-1]["content"]
        history = parsed_msgs[:-1]

    result = await run_genie_turn(latest_user, history, db, user)

    # Persist chat turn for history
    if latest_user:
        db.add(
            ChatMessage(
                id=f"cm_{uuid.uuid4().hex[:14]}",
                user_id=user.id,
                session_id=session_id,
                role="user",
                content=latest_user,
                tool_trace=[],
            )
        )
    db.add(
        ChatMessage(
            id=f"cm_{uuid.uuid4().hex[:14]}",
            user_id=user.id,
            session_id=session_id,
            role="assistant",
            content=result.reply,
            tool_trace=[t.to_dict() for t in result.tool_trace],
        )
    )
    db.commit()

    return StreamingResponse(
        stream_genie_sse(result),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/history")
def agent_history(
    session_id: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sid = session_id or f"sess_{user.id}"
    rows = (
        db.query(ChatMessage)
        .filter(ChatMessage.user_id == user.id, ChatMessage.session_id == sid)
        .order_by(ChatMessage.created_at.asc())
        .limit(50)
        .all()
    )
    return {
        "session_id": sid,
        "messages": [
            {
                "id": r.id,
                "role": r.role,
                "content": r.content,
                "tool_trace": r.tool_trace or [],
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
    }
