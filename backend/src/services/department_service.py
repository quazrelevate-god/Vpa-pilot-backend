"""
Department ticketing workflow — the state machine + activity log.

PA (monitoring) actions:  route_to_department, forward_external, close, reopen
Department actions:       accept, forward, progress, resolve

Every action appends a TicketEvent (actor + timestamp + remarks) so the PA
portal can render a complete "who did what when" timeline. Department actions
verify the acting department owns the ticket.
"""
from datetime import datetime
from src.core.timeutil import now_utc
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.core import crypto
from src.models.appointment_models import Appointment, Citizen
from src.models.ticket_models import (
    Ticket, TicketAttachment, TicketStatus,
)
from src.models.activity_models import Activity
from src.models.grievance_summary_record import GrievanceSummaryRecord
from enum import Enum


# v2: TicketEventType enum removed from the model layer — action_type strings
# live on the unified Activity table. Single source of truth is
# src.models.activity_types.ActivityAction; TicketEventType stays as a local
# alias so existing call sites (TicketEventType.X.value) keep working.
from src.models.activity_types import ActivityAction as TicketEventType  # noqa: E402
from src.models.school_department import SchoolDepartment, department_label
from src.models.registry_models import DepartmentRegistry
from src.core.utils import utc_iso


# ── Internal helpers ──────────────────────────────────────────────────────────

async def _get(db: AsyncSession, ticket_id: int) -> Ticket:
    t = await db.get(Ticket, ticket_id)
    if t is None:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    return t


def _event(db: AsyncSession, ticket_id: int, event_type: str, actor: str,
           note: Optional[str] = None, payload: Optional[dict] = None) -> None:
    """v2: Activity row keeps structured payload for the PA timeline."""
    db.add(Activity(
        ticket_id=ticket_id,
        user=actor,
        action_type=event_type,
        message=note,
        payload=payload,
    ))


async def valid_department(db: AsyncSession, value: str) -> str:
    """Validate a department key against the DB-backed registry.

    Previously this called ``SchoolDepartment(value)`` — the *hardcoded* enum.
    That silently broke the ticket-assign flow the moment Settings > Dept
    Accounts added a custom department: the frontend read from DB (11 rows),
    the user picked the new one, the write side rejected it as "Unknown".
    Now the check hits ``department_registry`` (source of truth for both read
    and write) and accepts any active row.
    """
    if not (value or "").strip():
        raise HTTPException(status_code=400, detail="Department is required.")
    exists = await db.scalar(
        select(DepartmentRegistry.key)
        .where(DepartmentRegistry.key == value)
        .where(DepartmentRegistry.is_active.is_(True))
    )
    if exists is None:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown or inactive department '{value}'. "
                   "Add it under Settings > Departments, or activate it, first.",
        )
    return value


# ── PA (monitoring) actions ───────────────────────────────────────────────────

async def route_to_department(db: AsyncSession, ticket_id: int, department: str,
                              actor: str, note: Optional[str] = None) -> dict:
    """PA assigns the ticket to a school department.

    Landing status is ASSIGNED — the PA's job is done once a department owns
    the row. The department accepts to move it to IN_PROGRESS. AWAITING_DEPARTMENT
    is kept in the enum for backward compat but new assigns don't use it.
    """
    dept = await valid_department(db, department)
    t = await _get(db, ticket_id)
    prev = t.department
    t.department = dept
    t.status = TicketStatus.ASSIGNED.value
    t.accepted_at = None
    t.accepted_by = None
    _event(db, ticket_id, TicketEventType.ROUTED_TO_DEPARTMENT.value, actor,
           note=note, payload={"from": prev, "to": dept})
    await db.commit()
    return {"status": t.status, "department": dept}


async def forward_external(db: AsyncSession, ticket_id: int, ministry: str,
                          reason: str, actor: str) -> dict:
    """Non-school ticket — forwarded out to another ministry. Terminal state."""
    if not (reason or "").strip():
        raise HTTPException(status_code=400, detail="A reason is required to forward.")
    t = await _get(db, ticket_id)
    t.status = TicketStatus.FORWARDED_TO_DEPT.value
    t.forwarded_to_dept = ministry
    t.forwarded_at = now_utc()
    t.forwarded_by = actor
    t.forwarded_notes = reason
    _event(db, ticket_id, TicketEventType.FORWARDED_TO_DEPT.value, actor,
           note=reason, payload={"ministry": ministry})
    await db.commit()
    return {"status": t.status}


# The default School Education ministry. Petitions/uploads classified under any
# other ministry are auto-forwarded out of the school department workflow.
SCHOOL_MINISTRY = "school_education_tamil_dev_info_publicity"


async def forward_if_non_school(db: AsyncSession, ticket_id: int,
                                ministry: Optional[str], actor: str) -> bool:
    """If the AI ministry is not School Education, forward the freshly-created
    ticket out to that ministry. Returns True when a forward happened. Shared by
    the scanned-upload and QR/staff petition approve paths."""
    if ministry and ministry != SCHOOL_MINISTRY:
        await forward_external(
            db, ticket_id, ministry=ministry,
            reason="Non-school ministry — forwarded from petition review.",
            actor=actor,
        )
        return True
    return False


async def close_ticket(db: AsyncSession, ticket_id: int, actor: str,
                      closure_reason: Optional[str] = None, note: Optional[str] = None) -> dict:
    """PA closes a resolved ticket."""
    t = await _get(db, ticket_id)
    if t.status not in (TicketStatus.RESOLVED.value, TicketStatus.FORWARDED_TO_DEPT.value):
        raise HTTPException(status_code=409, detail="Only resolved/forwarded tickets can be closed.")
    t.status = TicketStatus.CLOSED.value
    t.closed_at = now_utc()
    t.closure_reason = closure_reason
    _event(db, ticket_id, TicketEventType.CLOSED.value, actor,
           note=note, payload={"closure_reason": closure_reason})
    await db.commit()
    return {"status": t.status}


async def reopen_ticket(db: AsyncSession, ticket_id: int, actor: str,
                       note: Optional[str] = None) -> dict:
    """PA reopens a closed/resolved ticket — back to the owning department."""
    t = await _get(db, ticket_id)
    t.status = (TicketStatus.IN_PROGRESS.value if t.department
                else TicketStatus.OPEN.value)
    t.reopened_at = now_utc()
    t.reopen_count = (t.reopen_count or 0) + 1
    t.closed_at = None
    _event(db, ticket_id, TicketEventType.REOPENED.value, actor, note=note)
    await db.commit()
    return {"status": t.status}


# ── Department actions (scoped to the acting department) ──────────────────────

async def _get_owned(db: AsyncSession, ticket_id: int, department: str) -> Ticket:
    t = await _get(db, ticket_id)
    if t.department != department:
        raise HTTPException(status_code=403, detail="This ticket is not assigned to your department.")
    return t


async def dept_add_attachment(db: AsyncSession, ticket_id: int, department: str,
                              filename: str, raw: bytes, mime: str) -> Optional[dict]:
    """Attach a PA/dept-uploaded file (≤5 MB, image/PDF) to the ticket's case.

    Scoped to the acting department (403 if the ticket isn't theirs); reuses the
    shared appointment-attachment logic so it surfaces everywhere the case does.

    Threads ticket_id + actor into add_case_attachment so the Activity row
    that helper emits carries BOTH FKs (appointment + ticket) and the acting
    dept as the actor. Prior version dropped both — the activity landed only
    on the appointment and defaulted actor to "pa_admin", so the ticket
    drawer's timeline (which queries Activity by ticket_id) never showed
    dept-uploaded attachments and audit couldn't tell who uploaded.
    """
    t = await _get_owned(db, ticket_id, department)
    from src.services.dashboard_service import add_case_attachment
    return await add_case_attachment(
        db, t.appointment_id, filename, raw, mime,
        ticket_id=ticket_id,
        actor=department,
    )


async def dept_accept(db: AsyncSession, ticket_id: int, department: str) -> dict:
    t = await _get_owned(db, ticket_id, department)
    # New assigns land at ASSIGNED; legacy rows may still be AWAITING_DEPARTMENT.
    if t.status not in (TicketStatus.ASSIGNED.value, TicketStatus.AWAITING_DEPARTMENT.value):
        raise HTTPException(status_code=409, detail="Only tickets awaiting acceptance can be accepted.")
    t.status = TicketStatus.IN_PROGRESS.value
    t.accepted_at = now_utc()
    t.accepted_by = department
    _event(db, ticket_id, TicketEventType.DEPARTMENT_ACCEPTED.value, department)
    await db.commit()
    return {"status": t.status}


async def dept_forward(db: AsyncSession, ticket_id: int, department: str,
                      to_department: str, reason: str) -> dict:
    """Department forwards to another department — must re-accept there."""
    if not (reason or "").strip():
        raise HTTPException(status_code=400, detail="A reason is required to forward.")
    to_dept = await valid_department(db, to_department)
    if to_dept == department:
        raise HTTPException(status_code=400, detail="Cannot forward to the same department.")
    t = await _get_owned(db, ticket_id, department)
    t.department = to_dept
    # New dept-of-record sees an 'assigned' ticket, same as a PA assignment.
    t.status = TicketStatus.ASSIGNED.value
    t.accepted_at = None
    t.accepted_by = None
    _event(db, ticket_id, TicketEventType.DEPARTMENT_FORWARDED.value, department,
           note=reason, payload={"from": department, "to": to_dept})
    await db.commit()
    return {"status": t.status, "department": to_dept}


async def dept_progress(db: AsyncSession, ticket_id: int, department: str,
                       note: str, progress_pct: Optional[int] = None) -> dict:
    t = await _get_owned(db, ticket_id, department)
    if t.status != TicketStatus.IN_PROGRESS.value:
        raise HTTPException(status_code=409, detail="Accept the ticket before posting progress.")
    if progress_pct is not None:
        t.progress_pct = max(0, min(99, int(progress_pct)))
    _event(db, ticket_id, TicketEventType.PROGRESS_UPDATE.value, department,
           note=note, payload={"progress_pct": t.progress_pct})
    await db.commit()
    return {"progress_pct": t.progress_pct}


async def dept_resolve(db: AsyncSession, ticket_id: int, department: str,
                      remarks: str, attachments: List[Dict[str, Any]]) -> dict:
    """Resolve — mandatory remarks + at least one proof attachment."""
    if not (remarks or "").strip():
        raise HTTPException(status_code=400, detail="Resolution remarks are required.")
    if not attachments:
        raise HTTPException(status_code=400, detail="At least one proof attachment is required to resolve.")
    t = await _get_owned(db, ticket_id, department)
    if t.status != TicketStatus.IN_PROGRESS.value:
        raise HTTPException(status_code=409, detail="Accept the ticket before resolving.")
    for a in attachments:
        db.add(TicketAttachment(
            ticket_id=ticket_id, kind="resolution",
            storage_url=a["storage_url"], mime_type=a["mime_type"],
            file_size_bytes=a.get("file_size_bytes", 0),
            original_filename=a.get("original_filename"), uploaded_by=department,
        ))
    t.status = TicketStatus.RESOLVED.value
    t.resolved_at = now_utc()
    t.resolution_notes = remarks
    t.progress_pct = 100
    _event(db, ticket_id, TicketEventType.RESOLVED.value, department,
           note=remarks, payload={"attachments": len(attachments)})
    await db.commit()
    return {"status": t.status}


# ── Read: department-scoped list + detail ─────────────────────────────────────

def _decode(v):
    return crypto.decrypt(v) if v is not None else v


def _ticket_row(t: Ticket, appt: Optional[Appointment], citizen: Optional[Citizen],
                summary: Optional[GrievanceSummaryRecord],
                last_progress_at: Optional[datetime] = None) -> dict:
    # v2: name lives on the Citizen record only.
    name = _decode(citizen.encrypted_name) if citizen else "—"
    mobile = _decode(citizen.encrypted_mobile) if citizen else "—"
    # Last progress activity, not Ticket.updated_at: a progress note that
    # leaves the % unchanged writes only an Activity row (updated_at stays
    # put), and updated_at also moves on PA-side edits. Falls back to the
    # accept time so a just-accepted ticket still has a sortable stamp.
    lp = last_progress_at or t.accepted_at
    return {
        "id": t.id,
        "ticket_number": t.ticket_number,
        "status": t.status,
        "department": t.department,
        "department_label": department_label(t.department) if t.department else None,
        "progress_pct": t.progress_pct,
        "citizen_name": name,
        "citizen_mobile": mobile,
        "token": f"TKN{appt.token_assigned}" if appt else None,
        "citizen_ask": summary.citizen_ask if summary else None,
        "priority": summary.priority if summary else None,
        "created_at": utc_iso(t.created_at),
        "accepted_at": utc_iso(t.accepted_at) if t.accepted_at else None,
        "resolved_at": utc_iso(t.resolved_at) if t.resolved_at else None,
        "last_progress_at": utc_iso(lp) if lp else None,
    }


async def list_for_department(db: AsyncSession, department: str,
                              status_filter: Optional[str] = None) -> List[dict]:
    # Special view: tickets THIS dept forwarded out to another department.
    # These tickets no longer live under `Ticket.department == me`; we
    # reconstruct the list from the activity log so the dept can still audit
    # what they sent on and where.
    if status_filter == "forwarded_out":
        # Distinct ticket ids this dept ever forwarded, then pull the tickets.
        # Two-step avoids Postgres's DISTINCT-vs-ORDER-BY constraint.
        forwarded_ids = (
            select(Activity.ticket_id)
            .where(
                Activity.user == department,
                Activity.action_type == TicketEventType.DEPARTMENT_FORWARDED.value,
            )
            .distinct()
        )
        stmt = (
            select(Ticket)
            .where(Ticket.id.in_(forwarded_ids))
            .order_by(Ticket.created_at.desc())
        )
    else:
        stmt = (
            select(Ticket)
            .where(Ticket.department == department)
            .order_by(Ticket.created_at.desc())
        )
        if status_filter:
            stmt = stmt.where(Ticket.status == status_filter)
    tickets = (await db.execute(stmt)).scalars().all()
    if not tickets:
        return []
    appt_ids = [t.appointment_id for t in tickets]
    appts = {a.id: a for a in (await db.execute(
        select(Appointment).options(selectinload(Appointment.citizen)).where(Appointment.id.in_(appt_ids))
    )).scalars().all()}
    summaries = {s.appointment_id: s for s in (await db.execute(
        select(GrievanceSummaryRecord).where(
            GrievanceSummaryRecord.appointment_id.in_(appt_ids),
            GrievanceSummaryRecord.is_latest == True,  # noqa: E712
        )
    )).scalars().all()}
    # Latest progress_update per ticket — one grouped query for the page,
    # not one per row. Drives the In Progress "recently updated first" sort.
    ticket_ids = [t.id for t in tickets]
    last_progress = dict((await db.execute(
        select(Activity.ticket_id, func.max(Activity.created_at))
        .where(
            Activity.ticket_id.in_(ticket_ids),
            Activity.action_type == TicketEventType.PROGRESS_UPDATE.value,
        )
        .group_by(Activity.ticket_id)
    )).all())
    out = []
    for t in tickets:
        a = appts.get(t.appointment_id)
        out.append(_ticket_row(t, a, a.citizen if a else None, summaries.get(t.appointment_id),
                               last_progress.get(t.id)))
    return out


async def get_detail(db: AsyncSession, ticket_id: int,
                     department: Optional[str] = None) -> dict:
    """Full ticket detail: row + petition context + activity timeline + attachments.
    If `department` is given, verify ownership (department view)."""
    t = (await db.execute(
        select(Ticket)
        .options(selectinload(Ticket.attachments))
        .where(Ticket.id == ticket_id)
    )).scalar_one_or_none()
    if t is None:
        raise HTTPException(status_code=404, detail="Ticket not found.")
    if department is not None and t.department != department:
        # Relaxation: if THIS dept was ever an actor on this ticket (e.g.
        # forwarded it out, or accepted then forwarded), allow read-only
        # detail so the dept can audit its own history without owning the
        # ticket. Write actions still require ownership (checked in
        # _get_owned inside each mutation).
        was_actor = await db.scalar(
            select(Activity.id).where(
                Activity.ticket_id == ticket_id,
                Activity.user == department,
            ).limit(1)
        )
        if not was_actor:
            raise HTTPException(status_code=403, detail="Not assigned to your department.")

    # v2: events come from the unified activity table (Activity.ticket_id).
    ticket_events = list((await db.execute(
        select(Activity)
        .where(Activity.ticket_id == ticket_id)
        .order_by(Activity.created_at.asc())
    )).scalars().all())

    appt = (await db.execute(
        select(Appointment)
        .options(
            selectinload(Appointment.citizen),
            selectinload(Appointment.attachments),
        )
        .where(Appointment.id == t.appointment_id)
    )).scalar_one_or_none()
    summary = (await db.execute(
        select(GrievanceSummaryRecord).where(
            GrievanceSummaryRecord.appointment_id == t.appointment_id,
            GrievanceSummaryRecord.is_latest == True,  # noqa: E712
        )
    )).scalar_one_or_none()

    from src.services.storage_service import get_file_url

    def _dept_file_url(storage_path: str) -> str:
        """Rewrite the shared /api/files/... URL onto the dept-guarded route.

        get_file_url returns a PA-side URL (/api/files/...), which is gated by
        the dash_session cookie. Dept staff carry dept_session instead, so we
        route them through /department/api/files/... which mirrors the same
        file backend but with require_department auth.
        """
        u = get_file_url(storage_path)
        if u.startswith("/api/files/"):
            return "/department" + u
        return u

    row = _ticket_row(t, appt, appt.citizen if appt else None, summary)
    row.update({
        "description": _decode(appt.encrypted_grievance) if (appt and appt.encrypted_grievance) else None,
        "summary": summary.summary if summary else None,
        "summary_ta": summary.summary_ta if summary else None,
        "citizen_ask": summary.citizen_ask if summary else None,
        "key_details": (summary.key_details if summary else []) or [],
        "resolution_notes": t.resolution_notes,
        "forwarded_notes": t.forwarded_notes,
        "events": [
            {"type": e.action_type, "actor": e.user, "note": e.message,
             "payload": e.payload, "at": utc_iso(e.created_at)}
            for e in ticket_events
        ],
        # Attachments come from two places:
        #   1. Appointment.attachments — the original citizen petition
        #      (images/PDFs from QR intake, AI upload, or walk-in scan).
        #      Tagged kind='petition' so the dept UI groups it under
        #      "Original petition".
        #   2. Ticket.attachments — resolution proofs the dept uploaded when
        #      closing out the case. Already carry kind='resolution'.
        "attachments": (
            [
                {
                    "url": _dept_file_url(a.storage_url),
                    "mime": a.mime_type,
                    "name": Path(a.storage_url).name if a.storage_url else "petition",
                    "kind": "petition",
                    "by": None,
                    "at": utc_iso(a.created_at),
                }
                for a in (appt.attachments if appt else [])
            ] + [
                {
                    "url": _dept_file_url(a.storage_url),
                    "mime": a.mime_type,
                    "name": a.original_filename,
                    "kind": a.kind,
                    "by": a.uploaded_by,
                    "at": utc_iso(a.created_at),
                }
                for a in t.attachments
            ]
        ),
    })
    return row


async def department_counts(db: AsyncSession, department: str) -> Dict[str, int]:
    from src.services.admin_lookup import admin
    rows = await db.execute(
        select(Ticket.status_id, func.count(Ticket.id))
        .where(Ticket.department == department)
        .group_by(Ticket.status_id)
    )
    counts = {admin.display_name(status_id): n for status_id, n in rows if status_id is not None}
    # forwarded_out is a virtual segment computed from the activity log —
    # the tickets themselves no longer live under this dept.
    forwarded_out = await db.scalar(
        select(func.count(func.distinct(Activity.ticket_id)))
        .where(
            Activity.user == department,
            Activity.action_type == TicketEventType.DEPARTMENT_FORWARDED.value,
        )
    ) or 0
    if forwarded_out:
        counts["forwarded_out"] = int(forwarded_out)
    return counts
