import base64
import uuid
from typing import Any, Dict, List

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..agent_py import detect_language, run_genie_turn, stream_genie_sse
from ..config import get_settings
from ..database import get_db
from ..models import ChatMessage, User
from ..schemas import AgentChatRequest
from ..security import get_current_user, get_optional_user


router = APIRouter(prefix="/api/agent", tags=["agent"])


class TranscribeRequest(BaseModel):
    audio_base64: str
    mime_type: str = "audio/webm"


@router.post("/transcribe")
async def transcribe_voice_auto(
    payload: TranscribeRequest,
    _user: User | None = Depends(get_optional_user),
):
    """
    TRUE automatic multilingual voice transcription using Gemini 2.5 Flash native audio.
    Accurately transcribes English, Telugu (తెలుగు), Hindi (हिंदी), Tenglish, Hinglish,
    and mid-sentence code-switching WITHOUT requiring manual language selection!
    """
    settings = get_settings()
    api_key = settings.effective_gemini_api_key
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail={"code": "NO_GEMINI_KEY", "message": "Gemini API key not configured for auto audio transcription."},
        )

    raw_b64 = (payload.audio_base64 or "").strip()
    if "," in raw_b64:
        raw_b64 = raw_b64.split(",", 1)[1]
    if not raw_b64:
        raise HTTPException(status_code=400, detail={"code": "EMPTY_AUDIO", "message": "Empty audio payload."})

    # Guard size (~8 MB binary max)
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=False)
    except Exception:
        raise HTTPException(status_code=400, detail={"code": "INVALID_AUDIO", "message": "Invalid base64 audio."})
    if len(raw_bytes) < 400:
        return {"transcript": "", "detected_language": "english", "engine": "gemini-2.5-flash"}
    if len(raw_bytes) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail={"code": "AUDIO_TOO_LARGE", "message": "Audio clip too large."})

    mime = (payload.mime_type or "audio/webm").split(";")[0].strip().lower()
    if mime not in ("audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg", "audio/aac", "audio/x-m4a"):
        mime = "audio/webm"

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
    prompt = (
        "You are a strict speech-to-text transcriber for an Indian food-ordering app.\n"
        "RULES:\n"
        "1. If the audio is silent, faint room/fan/AC hum, breathing, clicks, or has NO clear human speech, "
        "return EXACTLY: NO_SPEECH\n"
        "2. NEVER guess, invent, or hallucinate words or dishes when speech is absent or unclear.\n"
        "3. When clear human speech IS heard, transcribe it faithfully in the EXACT language or code-mixed style spoken "
        "(English, Telugu in Telugu script, Hindi in Devanagari script, Tenglish, Hinglish, or mixed). "
        "Common terms when actually spoken: biryani, kaju fried rice, paneer, masala dosa, idli, vada, punugulu, "
        "pesarattu, manchurian, butter chicken, naan, curd rice, veg, jain, spicy, mild, under, Razorpay, UPI, COD, "
        "pay on delivery, Home, Work, yes, no, order, cancel. "
        "Keep numbers and prices as digits (e.g., 2, 300, 350).\n"
        "4. Return ONLY the transcript text (or NO_SPEECH) with no quotes, labels, or explanations."
    )
    body = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime, "data": raw_b64}},
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.0,
            "maxOutputTokens": 256,
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(url, json=body)
            # Safe retry if an API revision rejects thinkingConfig
            if resp.status_code == 400 and "thinking" in resp.text.lower():
                body["generationConfig"].pop("thinkingConfig", None)
                resp = await client.post(url, json=body)
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=503,
                    detail={"code": "TRANSCRIBE_UNAVAILABLE", "message": f"Gemini audio status {resp.status_code}"},
                )
            data = resp.json()
            candidates = data.get("candidates") or []
            parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
            transcript = " ".join(p.get("text", "") for p in parts).strip().strip('"').strip("'")
            low_t = transcript.lower().strip(" .!?,[]()")
            if (
                not low_t
                or low_t in {
                    "no_speech", "no speech", "silence", "silent", "none", "empty",
                    "inaudible", "unintelligible", "blank", "music", "noise", "background noise",
                }
                or "no_speech" in low_t
                or "no clear speech" in low_t
                or "no speech detected" in low_t
            ):
                transcript = ""
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "TRANSCRIBE_ERROR", "message": str(exc)[:160]},
        )

    return {
        "transcript": transcript,
        "detected_language": detect_language(transcript),
        "engine": "gemini-2.5-flash",
    }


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
