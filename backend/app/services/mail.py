import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import urlencode

from starlette.concurrency import run_in_threadpool

from app.core.config import settings


def _send_email(recipient: str, subject: str, body: str) -> None:
    message = EmailMessage()
    message["From"] = settings.MAIL_FROM
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=4) as smtp:
        if settings.SMTP_STARTTLS:
            smtp.starttls(context=ssl.create_default_context())
        if settings.SMTP_USERNAME:
            smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
        smtp.send_message(message)


def build_closure_url(code: str, ticket_id: str, token: str) -> str:
    base_url = settings.PUBLIC_BASE_URL.rstrip("/")
    params = urlencode({"verifyTicket": code, "ticketId": ticket_id, "token": token})
    return f"{base_url}/?{params}"


def send(recipient: str, code: str, ticket_id: str, token: str):
    verify_url = build_closure_url(code, ticket_id, token)
    _send_email(
        recipient,
        f"Tiketa {code}: please review and confirm resolution",
        f"Your ticket {code} has been marked resolved by IT Support.\n\n"
        f"Review and confirm here:\n{verify_url}\n\n"
        "Only confirm after verifying that the issue is fixed. "
        "If not confirmed within 1 hour, the ticket will close automatically "
        "(you may still reopen it within 1 hour if the issue persists).",
    )


async def send_closure(recipient: str, code: str, ticket_id: str, token: str):
    await run_in_threadpool(send, recipient, code, ticket_id, token)


def send_assigned(recipient: str, code: str, technician_name: str):
    track_url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/?track={code}"
    _send_email(
        recipient,
        f"Tiketa {code}: assigned to {technician_name}",
        f"Your ticket {code} is now in progress and assigned to {technician_name}.\n\n"
        f"Track status here:\n{track_url}\n",
    )


async def send_ticket_assigned(recipient: str, code: str, technician_name: str):
    await run_in_threadpool(send_assigned, recipient, code, technician_name)


def send_recovery(recipient: str, username: str, token: str):
    _send_email(
        recipient,
        "Tiketa: password recovery",
        f"A password recovery was requested for your Tiketa account '{username}'.\n\n"
        f"Recovery Code:\n{token}\n\n"
        f"Paste this code into the Staff Sign In -> Forgot Password screen on {settings.PUBLIC_BASE_URL} "
        "and choose a new password (12+ characters).\n"
        "This code expires in 15 minutes and can only be used once.\n\n"
        "If you did not request this, you can ignore this email.",
    )


async def send_password_recovery(recipient: str, username: str, token: str):
    await run_in_threadpool(send_recovery, recipient, username, token)


def send_email_change(recipient: str, username: str, code: str):
    _send_email(
        recipient,
        "Tiketa: verify your new email address",
        f"A request was made to set this email address for your Tiketa account '{username}'.\n\n"
        f"Verification Code: {code}\n\n"
        "Enter this 6-digit code in My Profile -> Change Email to confirm your email works.\n"
        "This code expires in 15 minutes and can only be used once.\n\n"
        "If you did not request this, you can ignore this email.",
    )


async def send_email_change_verification(recipient: str, username: str, code: str):
    await run_in_threadpool(send_email_change, recipient, username, code)


def send_pause_reminder(recipient: str, code: str, minutes_paused: int):
    label = "1 hour" if minutes_paused >= 60 else "30 minutes"
    workbench_url = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/workbench"
    _send_email(
        recipient,
        f"Tiketa {code}: paused for {label}",
        f"Your assigned ticket {code} has been paused for {label}.\n\n"
        f"Open your workbench to resume or resolve it:\n{workbench_url}\n",
    )


async def send_paused_reminder(recipient: str, code: str, minutes_paused: int):
    await run_in_threadpool(send_pause_reminder, recipient, code, minutes_paused)
