"""Real loopback authority fixture. Private launch tickets travel over IPC only."""
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from serve_music import make_server


def emit(value):
    print(json.dumps(value), flush=True)


with TemporaryDirectory(prefix="matumbo-music-browser-") as state_dir:
    server = make_server(0, state_dir=state_dir)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}"
    try:
        emit({"base": base})
        for line in sys.stdin:
            operation = json.loads(line)["operation"]
            if operation == "ticket":
                ticket = server.music_authority.mint_owner_ticket()
                emit({"url": base + "/?feature=music#music-ticket=" + ticket})
            elif operation == "restart":
                port = server.server_port
                server.shutdown()
                thread.join()
                server.server_close()
                server.music_authority.close()
                server = make_server(port, state_dir=state_dir)
                thread = Thread(target=server.serve_forever, daemon=True)
                thread.start()
                emit({"restarted": True})
            elif operation == "exit":
                break
            else:
                raise ValueError("Unknown fixture operation")
    finally:
        server.shutdown()
        thread.join()
        server.server_close()
        server.music_authority.close()
