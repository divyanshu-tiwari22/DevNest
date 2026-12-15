from __future__ import annotations

import logging
import smtplib
from collections.abc import Callable
from dataclasses import dataclass
from email.message import EmailMessage

import httpx

from app.core.config import Settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PasswordResetEmailPayload:
    """Envelope sent to Resend, SMTP, or a test stub when dispatching a password reset link."""

    to_email: str
    username: str
    reset_url: str
    expires_minutes: int


class EmailService:
    """Delivers transactional emails via Resend HTTP API, SMTP, or console dev fallback."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._custom_sender: Callable[[PasswordResetEmailPayload], None] | None = None

    def set_email_sender(
        self, sender: Callable[[PasswordResetEmailPayload], None] | None
    ) -> None:
        """Override email transport cleanly in automated integration tests."""
        self._custom_sender = sender

    def delivery_mode(self) -> str:
        """Report which email delivery channel is active without hitting external APIs."""
        if self._custom_sender is not None:
            return "custom"
        if (self._settings.resend_api_key or "").strip():
            return "resend"
        if (self._settings.smtp_host or "").strip():
            return "smtp"
        return "console"

    @staticmethod
    def _extract_token(reset_url: str) -> str:
        if "token=" not in reset_url:
            return ""
        return reset_url.split("token=", 1)[1].split("&", 1)[0].strip()

    def _effective_from_address(self) -> str:
        configured = (self._settings.smtp_from or "").strip()
        smtp_user = (self._settings.smtp_user or "").strip()
        if (not configured or configured == "no-reply@devnest.local") and "@" in smtp_user:
            return smtp_user
        return configured or "no-reply@devnest.local"

    def send_password_reset(self, payload: PasswordResetEmailPayload) -> None:
        """Dispatch a password reset email through the active configured provider."""
        if self._custom_sender is not None:
            self._custom_sender(payload)
            return

        if (self._settings.resend_api_key or "").strip():
            self._send_via_resend(payload)
            return

        if (self._settings.smtp_host or "").strip():
            self._send_via_smtp(payload)
            return

        logger.info(
            "Password reset requested for %s (%s). Dev reset link: %s (expires in %dm)",
            payload.username,
            payload.to_email,
            payload.reset_url,
            payload.expires_minutes,
        )

    def _send_via_resend(self, payload: PasswordResetEmailPayload) -> None:
        sender_addr = self._effective_from_address()
        token_code = self._extract_token(payload.reset_url)
        subject = "Reset your DevNest password"
        text_body = (
            f"Hi {payload.username},\n\n"
            f"We received a request to reset your DevNest password.\n"
            f"Open this link within {payload.expires_minutes} minutes:\n"
            f"{payload.reset_url}\n\n"
            + (f"Or copy this reset verification code:\n{token_code}\n\n" if token_code else "")
            + "If you did not request this change, you can safely ignore this email."
        )
        html_body = (
            f"<p>Hi <strong>{payload.username}</strong>,</p>"
            "<p>We received a request to reset your DevNest password.</p>"
            f'<p><a href="{payload.reset_url}">Reset Password</a> '
            f"(expires in {payload.expires_minutes} minutes)</p>"
            + (
                f"<p>Verification code: <code>{token_code}</code></p>"
                if token_code
                else ""
            )
            + "<p>If you did not request this change, you can safely ignore this message.</p>"
        )

        with httpx.Client(timeout=10.0) as client:
            resp = client.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {self._settings.resend_api_key.strip()}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": sender_addr,
                    "to": [payload.to_email],
                    "subject": subject,
                    "text": text_body,
                    "html": html_body,
                },
            )
            resp.raise_for_status()

    def _send_via_smtp(self, payload: PasswordResetEmailPayload) -> None:
        token_code = self._extract_token(payload.reset_url)
        msg = EmailMessage()
        msg["Subject"] = "Reset your DevNest password"
        msg["From"] = self._effective_from_address()
        msg["To"] = payload.to_email
        msg.set_content(
            f"Hi {payload.username},\n\n"
            f"Reset your DevNest password using this link (expires in {payload.expires_minutes} minutes):\n"
            f"{payload.reset_url}\n\n"
            + (f"Or paste this reset verification code:\n{token_code}\n\n" if token_code else "")
            + "If you did not request this reset, please ignore this email."
        )

        host = self._settings.smtp_host.strip()
        port = self._settings.smtp_port or 587
        user = (self._settings.smtp_user or "").strip()
        password = self._settings.smtp_pass or ""

        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=10) as server:
                if user:
                    server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=10) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                if user:
                    server.login(user, password)
                server.send_message(msg)
