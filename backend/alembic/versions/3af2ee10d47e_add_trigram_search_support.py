"""add trigram search support

Revision ID: 3af2ee10d47e
Revises: f9b8cc4d94e6
Create Date: 2026-09-26 16:05:55.827415

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '3af2ee10d47e'
down_revision: Union[str, Sequence[str], None] = 'f9b8cc4d94e6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
