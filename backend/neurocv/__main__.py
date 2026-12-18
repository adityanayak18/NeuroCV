"""Run with: python -m neurocv  (binds to loopback by default)."""

import uvicorn

from neurocv.core.config import get_settings


def main() -> None:
    s = get_settings()
    if s.host not in ("127.0.0.1", "localhost", "::1"):
        print(f"WARNING: binding to {s.host} exposes your local interview data to the network.")
    uvicorn.run("neurocv.main:app", host=s.host, port=s.port, log_level="info", proxy_headers=False)


if __name__ == "__main__":
    main()
