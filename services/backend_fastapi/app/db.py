from contextlib import contextmanager
from typing import Iterator, Optional
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from .config import get_database_url

_pool: Optional[ConnectionPool] = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        dsn = get_database_url()
        if not dsn:
            raise RuntimeError(
                "DATABASE_URL is not configured. Set your Supabase Postgres / Supavisor Pooler connection string."
            )
        # prepare_threshold=None ensures compatibility with Supabase Supavisor Transaction Pooler (port 6543)
        _pool = ConnectionPool(
            conninfo=dsn,
            min_size=1,
            max_size=10,
            kwargs={"row_factory": dict_row, "prepare_threshold": None},
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def get_conn() -> Iterator:
    pool = get_pool()
    with pool.connection() as conn:
        yield conn
