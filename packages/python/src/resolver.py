def _typerion_create_resolver(fetch_file):
    import asyncio
    import hashlib
    import re
    import sys
    from urllib.parse import urlparse

    import micropip
    import pyodide_js
    from micropip._vendored.packaging.src.packaging.markers import default_environment
    from micropip._vendored.packaging.src.packaging.utils import canonicalize_name
    from micropip.transaction import Transaction
    from pyodide.http import pyfetch

    expected_micropip = "0.11.1"
    expected_pyodide = "314.0.7"
    expected_python = (3, 14, 2)
    if micropip.__version__ != expected_micropip:
        raise RuntimeError(f"Expected micropip {expected_micropip}, got {micropip.__version__}.")
    if pyodide_js.version != expected_pyodide or sys.version_info[:3] != expected_python:
        raise RuntimeError(f"Expected Pyodide {expected_pyodide} with CPython 3.14.2.")

    manager = micropip._package_manager_singleton
    native_compat = manager.compat_layer
    catalog = native_compat.lockfile_packages
    sha256_pattern = re.compile(r"[a-fA-F0-9]{64}")

    class ResolverCompatibility(native_compat):
        # Keep fetch injection local to this transaction, not the interpreter's global fetch.
        @staticmethod
        async def fetch_bytes(url, kwargs):
            if urlparse(url).scheme != "https":
                raise ValueError(f"Expected an HTTPS wheel URL, got {url!r}.")
            response = await pyfetch(url, fetcher=fetch_file, **kwargs)
            response.raise_for_status()
            return await response.bytes()

        @staticmethod
        async def fetch_string_and_headers(url, kwargs):
            response = await pyfetch(url, fetcher=fetch_file, **kwargs)
            response.raise_for_status()
            return await response.string(), response.headers

    class ObservedTransaction(Transaction):
        def __post_init__(self):
            super().__post_init__()
            self.satisfied_sdk = {}

        def check_version_satisfied(self, req, *, allow_reinstall=False):
            satisfied, version = super().check_version_satisfied(req, allow_reinstall=allow_reinstall)
            if satisfied and req.name not in self.locked:
                # Micropip omits preloaded distributions from both output lists.
                self.satisfied_sdk[req.name] = version
            return satisfied, version

    def sdk_closure(transaction):
        selected = {}
        roots = [(package.name, package.version) for package in transaction.pyodide_packages]
        roots.extend(transaction.satisfied_sdk.items())
        pending = list(roots)
        while pending:
            name, version = pending.pop()
            name = canonicalize_name(name)
            package = catalog.get(name)
            if package is None:
                raise ValueError(f"The preloaded distribution {name} is absent from the pinned SDK catalog.")
            if version is not None and str(package["version"]) != version:
                raise ValueError(f"The selected SDK package {name}=={version} differs from its pinned catalog version.")
            if name in selected:
                continue
            digest = package.get("sha256")
            if not isinstance(digest, str) or sha256_pattern.fullmatch(digest) is None:
                raise ValueError(f"The pinned SDK package {name} has no valid SHA-256 digest.")
            selected[name] = {"name": name, "version": str(package["version"]), "sha256": digest.lower()}
            # This is an already-versioned SDK dependency graph, not a second resolver.
            pending.extend((dependency, None) for dependency in package["depends"])
        return selected

    async def resolve(request):
        # Coupled to micropip 0.11.1 because gather resolves and downloads without installation.
        # Upstream transaction.py at tag 0.11.1, commit 70cef478300b6881c45cbf0c652a57c8c3b34e17.
        transaction = ObservedTransaction(
            _compat_layer=ResolverCompatibility,
            ctx=default_environment(),
            ctx_extras=[],
            keep_going=False,
            deps=True,
            pre=False,
            fetch_kwargs={},
            index_urls=manager.index_urls,
            constraints=request["constraints"],
            reinstall=False,
        )
        existing_tasks = asyncio.all_tasks()
        try:
            await transaction.gather_requirements(request["requirements"])
            sdk = sdk_closure(transaction)
            wheels = {}
            for wheel in transaction.wheels:
                name = canonicalize_name(wheel.name)
                if any(tag.abi != "none" or tag.platform != "any" for tag in wheel.tags):
                    raise ValueError(f"The selected artifact {wheel.filename} is not a platform-independent wheel.")
                if not isinstance(wheel.sha256, str) or sha256_pattern.fullmatch(wheel.sha256) is None:
                    raise ValueError(f"The selected wheel {name}=={wheel.version} has no valid expected SHA-256 digest.")
                if wheel._data is None:
                    raise RuntimeError(f"Micropip did not download {wheel.filename}.")
                digest = wheel.sha256.lower()
                if hashlib.sha256(wheel._data).hexdigest() != digest:
                    raise ValueError(f"The downloaded wheel {name}=={wheel.version} does not match its expected SHA-256 digest.")
                if name in sdk:
                    raise ValueError(f"Micropip selected both an SDK package and a PyPI wheel for {name}.")
                previous = wheels.get(name)
                if previous is not None:
                    if previous["version"] != str(wheel.version) or previous["sha256"] != digest:
                        raise ValueError(f"Micropip selected conflicting artifacts for {name}.")
                    continue
                wheels[name] = {"name": name, "version": str(wheel.version), "url": wheel.url,
                                "sha256": digest, "bytes": wheel._data}
            return {"wheels": [wheels[name] for name in sorted(wheels)],
                    "pyodide": [sdk[name] for name in sorted(sdk)]}
        finally:
            # Native gather can leave sibling downloads running after an error.
            # The dedicated interpreter admits no other request until these tasks settle.
            pending = asyncio.all_tasks() - existing_tasks
            for task in pending:
                task.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)

    return resolve


_typerion_resolve = _typerion_create_resolver(_typerion_fetch_file)
