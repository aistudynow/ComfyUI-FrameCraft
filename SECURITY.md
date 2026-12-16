# Security Model

`ComfyUI-FrameCraft` treats all widget inputs, prompt payloads, and HTTP route parameters as untrusted.

1. **Zero Backend Network Access**: No shipped Python module imports or calls HTTP/socket clients.
2. **Strict Folder Containment**:
   - Media loaders (`Smart Load Image`, `Load & Extend Image`, `Image Stage Transform`, `Video Stage Transform`, `Load Video`) only resolve files inside ComfyUI's `input`, `output`, and `temp` directories.
   - `Save Image` and `Save Video` write strictly inside ComfyUI's `output` directory; symlinks escaping the root, `..` traversal, drive prefixes, UNC paths, and control characters are rejected before disk access.
3. **Sanitized Route Errors**: HTTP route errors pass through `nodes/_route_errors.py` so server filesystem paths are never leaked to clients.
4. **No Subprocess Execution**: Nothing from inputs or filenames is ever passed to a shell or subprocess.
