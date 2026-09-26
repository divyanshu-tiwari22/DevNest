"""enable pg_trgm and add username search index

Revision ID: 2f047c3468d3
Revises: 3af2ee10d47e
Create Date: 2026-09-26 16:13:21.430700

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '2f047c3468d3'
down_revision: Union[str, Sequence[str], None] = '3af2ee10d47e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")

    op.create_index(
        "idx_users_username_trgm",
        "users",
        ["username"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={
            "username": "gin_trgm_ops",
        },
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "idx_users_username_trgm",
        table_name="users",
    )

    op.execute("DROP EXTENSION IF EXISTS pg_trgm")
