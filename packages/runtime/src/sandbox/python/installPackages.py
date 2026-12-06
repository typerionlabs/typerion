def _create_typerion_package_installer():
    import ast
    import asyncio
    import contextvars
    import importlib.metadata
    import json
    import re
    import sys
    import tempfile
    from pathlib import Path

    from pyodide_js._api import lockfile_packages

    catalog = lockfile_packages.as_py_json()
    host_modules = frozenset(('__main__', 'cell', 'typerion', 'js', 'pyodide_js', 'pyodide', '_pyodide'))
    # Pyodide has no sockets, so pyodide_http sends urllib and requests through the browser. A cell
    # that names a web address, or imports a module that reads one, gets it before it runs, and no
    # other cell pays for it.
    web_address = re.compile(r'\bhttps?://')
    web_readers = frozenset(('requests', 'urllib', 'urllib3', 'pandas'))

    def normalize(name):
        return re.sub(r'[-_.]+', '-', name).lower()

    class AdmissionError(Exception):
        def __init__(self, code, message, module_name=None):
            super().__init__(message)
            self.code = code
            self.module_name = module_name

    def result(operation):
        try:
            return json.dumps(operation())
        except AdmissionError as error:
            details = {'code': error.code, 'message': str(error)}
            if error.module_name is not None:
                details['moduleName'] = error.module_name
            return json.dumps({'error': details})

    def needs_zones(tree, imported):
        # A cell reads zones when it imports zoneinfo, or calls typerion.input's datetime, whose value
        # is an aware datetime in its zone, by any name it binds. Any call named datetime counts, as
        # datetime.datetime(...) costs only an early download.
        if 'zoneinfo' in imported:
            return True
        if 'typerion' not in imported:
            return False
        names = {'datetime'} | {
            alias.asname
            for node in ast.walk(tree)
            if isinstance(node, ast.ImportFrom) and node.module == 'typerion.input'
            for alias in node.names
            if alias.name == 'datetime' and alias.asname is not None
        }
        return any(
            isinstance(node, ast.Call) and (
                (isinstance(node.func, ast.Name) and node.func.id in names)
                or (isinstance(node.func, ast.Attribute) and node.func.attr == 'datetime')
            )
            for node in ast.walk(tree)
        )

    class Installer:
        def __init__(self):
            self.environment = None
            self.wheels = {}
            self.owned = {}
            self.staging = None
            self.paths = {}
            self.task_owner = None

        def plan(self, source, environment_json, owned_json):
            return result(lambda: self._plan(source, environment_json, owned_json))

        def _plan(self, source, environment_json, owned_json):
            # The cell runner owns syntax diagnostics, including its original source locations.
            try:
                tree = ast.parse(source)
            except SyntaxError:
                return {'skip': True, 'sdk': [], 'named': [], 'downloads': [], 'pins': []}

            self.environment = json.loads(environment_json)
            self.owned = {pin['name']: pin for pin in json.loads(owned_json)}
            self.wheels = {}
            sdk_pins = {}
            for pin in self.environment['pyodide']:
                name = normalize(pin['name'])
                if name in sdk_pins:
                    raise AdmissionError('invalid-metadata', f'Duplicate locked SDK package {name}.')
                package = catalog.get(name)
                if package is None:
                    raise AdmissionError('unlocked', f'Python SDK package {name} is not in this interpreter’s fixed lock.')
                if package['version'] != pin['version'] or package['sha256'].lower() != pin['sha256'].lower():
                    raise AdmissionError('version-conflict', f'Python SDK package {name}@{pin["version"]} does not match this interpreter’s fixed version and SHA-256.')
                sdk_pins[name] = pin

            for name in sdk_pins:
                for dependency in catalog[name]['depends']:
                    dependency = normalize(dependency)
                    if dependency not in sdk_pins:
                        raise AdmissionError('unlocked', f'Locked SDK package {name} requires {dependency}, which is absent from the admitted environment.')

            downloads = []
            pins = []
            for index, wheel in enumerate(self.environment['wheels']):
                name = normalize(wheel['name'])
                if name in self.wheels or name in sdk_pins:
                    raise AdmissionError('invalid-metadata', f'Duplicate locked Python package {name}.')
                if name in catalog:
                    raise AdmissionError('version-conflict', f'Python package {name} belongs to this interpreter’s pinned SDK and cannot be replaced by a PyPI wheel.')
                pin = {'name': name, 'version': wheel['version'], 'sha256': wheel['sha256'].lower()}
                previous = self.owned.get(name)
                if previous is not None and (previous['version'] != pin['version'] or previous['sha256'] != pin['sha256']):
                    raise AdmissionError('version-conflict', f'Python package {name} is already admitted with a different version or SHA-256.')
                try:
                    installed = importlib.metadata.version(name)
                except importlib.metadata.PackageNotFoundError:
                    installed = None
                if installed is not None and (previous is None or installed != pin['version']):
                    raise AdmissionError('version-conflict', f'Installed Python package {name}@{installed} is not owned by this locked admission.')
                if previous is not None and installed is None:
                    raise AdmissionError('version-conflict', f'Previously admitted Python package {name} is no longer installed.')
                self.wheels[name] = wheel
                pins.append(pin)
                if previous is None:
                    downloads.append(index)

            modules = {}
            for entry in self.environment['modules']:
                module = entry['module']
                name = normalize(entry['packageName'])
                if name not in self.wheels and name not in sdk_pins:
                    raise AdmissionError('unlocked', f'Python module {module} names {name}, but that package is absent from the admitted environment.', module)
                if name in sdk_pins and module not in {
                    imported.split('.', 1)[0] for imported in catalog[name]['imports']
                }:
                    raise AdmissionError('module-mismatch', f'Locked SDK package {name} does not provide Python module {module}.', module)
                if module in modules and modules[module] != name:
                    raise AdmissionError('invalid-metadata', f'Python module {module} has conflicting locked packages.')
                modules[module] = name

            sdk_imports = {module: name for name, package in catalog.items() for module in package['imports']}
            imported = set()
            requested = {}
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    names = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                    names = [node.module]
                else:
                    continue
                for name in names:
                    parts = name.split('.')
                    requested.setdefault(parts[0], name)
                    imported.update('.'.join(parts[:end]) for end in range(1, len(parts) + 1))
            # The packages the cell's own imports name, apart from what they depend on or what loads them.
            named = {sdk_imports[module] for module in imported if module in sdk_imports}
            sdk = set(sdk_pins) | named
            sdk_roots = {module.split('.', 1)[0] for module in sdk_imports}
            for root, module in requested.items():
                if root in sdk_roots or root in host_modules or root in sys.stdlib_module_names or root in sys.builtin_module_names:
                    continue
                if root not in modules:
                    raise AdmissionError('unlocked', f'Python module {root} is unlocked. Add its package to the notebook and check it before running this cell.', module)
            # zoneinfo reads its zones from tzdata, Pyodide's own package, which a cell gets before it runs.
            if needs_zones(tree, imported) and 'tzdata' in catalog:
                sdk.add('tzdata')
            reads_web = web_address.search(source) is not None or not web_readers.isdisjoint(imported)
            if reads_web and 'pyodide-http' in catalog:
                sdk.add('pyodide-http')
            if self.wheels:
                sdk.add('micropip')
            return {'skip': False, 'sdk': sorted(sdk), 'named': sorted(named), 'downloads': downloads, 'pins': pins}

        def stage(self):
            self.staging = tempfile.TemporaryDirectory(prefix='typerion-wheels-')
            return self.staging.name

        def validate(self, paths_json):
            return result(lambda: self._validate(paths_json))

        def _validate(self, paths_json):
            import email.parser
            import zipfile

            from micropip._utils import check_compatible
            from micropip._vendored.packaging.src.packaging.markers import default_environment
            from micropip._vendored.packaging.src.packaging.requirements import Requirement
            from micropip._vendored.packaging.src.packaging.version import Version
            from micropip.metadata import wheel_dist_info_dir
            from micropip.wheelinfo import WheelInfo

            self.paths = {normalize(entry['name']): entry['path'] for entry in json.loads(paths_json)}
            requirements = {}
            provided_extras = {}
            module_files = {}
            for name, wheel in self.wheels.items():
                try:
                    path = self.paths.get(name)
                    if path is None:
                        distribution = importlib.metadata.distribution(name)
                        metadata = distribution.metadata
                        files = [str(file) for file in distribution.files or ()]
                    else:
                        if self.staging is None or Path(path).parent != Path(self.staging.name):
                            raise AdmissionError('invalid-wheel', f'Wheel for {name} is outside its owned staging directory.')
                        info = WheelInfo.from_url('emfs:' + path)
                        check_compatible(info.filename)
                        if normalize(info.name) != name or info.version != Version(wheel['version']):
                            raise AdmissionError('invalid-wheel', f'Wheel filename does not match locked Python package {name}@{wheel["version"]}.')
                        if not all(tag.abi == 'none' and tag.platform == 'any' for tag in info.tags):
                            raise AdmissionError('unsupported-wheel', f'Python package {name} is not a pure none-any wheel.')
                        with zipfile.ZipFile(path) as archive:
                            directory = wheel_dist_info_dir(archive, name)
                            metadata = email.parser.BytesParser().parsebytes(archive.read(directory + '/METADATA'))
                            files = archive.namelist()
                    if normalize(metadata['Name'] or '') != name or Version(metadata['Version'] or '') != Version(wheel['version']):
                        raise AdmissionError('invalid-metadata', f'Wheel metadata does not match locked Python package {name}@{wheel["version"]}.')
                    requirements[name] = [Requirement(text) for text in metadata.get_all('Requires-Dist', [])]
                    provided_extras[name] = {normalize(extra) for extra in metadata.get_all('Provides-Extra', [])}
                    module_files[name] = files
                except (ValueError, OSError, zipfile.BadZipFile) as cause:
                    raise RuntimeError(f'Cannot validate locked Python package {name}@{wheel["version"]}: {cause}') from cause

            for entry in self.environment['modules']:
                name = normalize(entry['packageName'])
                module = entry['module']
                if name not in self.wheels:
                    continue
                prefix = module.replace('.', '/')
                def supplies(file):
                    parts = file.split('/')
                    if len(parts) > 2 and parts[0].endswith('.data') and parts[1] in ('purelib', 'platlib'):
                        file = '/'.join(parts[2:])
                    return file == prefix + '.py' or (file.startswith(prefix + '/') and file.endswith('.py'))
                if not any(supplies(file) for file in module_files[name]):
                    raise AdmissionError('module-mismatch', f'Locked wheel for {name} does not provide Python module {module}.', module)

            # Check only admitted versions. Installed leftovers never fill a dependency gap.
            admitted = {name: pin['version'] for name, pin in self.wheels.items()}
            admitted.update({normalize(pin['name']): pin['version'] for pin in self.environment['pyodide']})
            extras = {name: {''} for name in self.wheels}
            pending = list(self.wheels)
            checked = set()
            marker_environment = default_environment()
            while pending:
                name = pending.pop()
                for extra in tuple(extras[name]):
                    if (name, extra) in checked:
                        continue
                    checked.add((name, extra))
                    for requirement in requirements[name]:
                        if requirement.marker and not requirement.marker.evaluate({**marker_environment, 'extra': extra}):
                            continue
                        dependency = normalize(requirement.name)
                        version = admitted.get(dependency)
                        if version is None:
                            raise AdmissionError('unlocked', f'Locked Python package {name} requires {requirement}, which is absent from the admitted environment.')
                        if not requirement.specifier.contains(version, prereleases=True):
                            raise AdmissionError('version-conflict', f'Locked Python package {name} requires {requirement}, but the admitted version is {version}.')
                        if requirement.url and (dependency not in self.wheels or requirement.url != self.wheels[dependency]['url']):
                            raise AdmissionError('unlocked', f'Locked Python package {name} requires an unadmitted URL for {dependency}.')
                        if dependency not in requirements:
                            if not requirement.extras:
                                continue
                            metadata = importlib.metadata.distribution(dependency).metadata
                            requirements[dependency] = [Requirement(text) for text in metadata.get_all('Requires-Dist', [])]
                            provided_extras[dependency] = {normalize(value) for value in metadata.get_all('Provides-Extra', [])}
                            extras[dependency] = {''}
                            pending.append(dependency)
                        for requested_extra in requirement.extras:
                            requested_extra = normalize(requested_extra)
                            if requested_extra not in provided_extras[dependency]:
                                raise AdmissionError('invalid-metadata', f'Locked Python package {dependency} does not provide requested extra {requested_extra}.')
                            if requested_extra not in extras[dependency]:
                                extras[dependency].add(requested_extra)
                                pending.append(dependency)
            return {'ok': True}

        async def install(self, on_progress):
            import micropip

            self.task_owner = contextvars.ContextVar('typerion_package_installer', default=None)
            token = self.task_owner.set(self)
            try:
                for completed, (name, path) in enumerate(self.paths.items()):
                    on_progress(self.wheels[name]['name'], completed, len(self.paths))
                    wheel = self.wheels[name]
                    try:
                        await micropip.install('emfs:' + path, deps=False)
                    except Exception as cause:
                        raise RuntimeError(f'Cannot install locked Python package {name}@{wheel["version"]}: {cause}') from cause
                on_progress(self.wheels[name]['name'], len(self.paths), len(self.paths))
            finally:
                self.task_owner.reset(token)

        def close(self):
            if self.task_owner is not None:
                return self._close_tasks()
            self._close_staging()

        async def _close_tasks(self):
            current = asyncio.current_task()
            try:
                # Concurrent authored tasks do not inherit this installer's capability.
                while True:
                    pending = {
                        task for task in asyncio.all_tasks()
                        if task is not current and task.get_context().get(self.task_owner) is self
                    }
                    if not pending:
                        return
                    for task in pending:
                        task.cancel()
                    await asyncio.gather(*pending, return_exceptions=True)
            finally:
                self._close_staging()

        def _close_staging(self):
            if self.staging is not None:
                self.staging.cleanup()
                self.staging = None

    return Installer()


_create_typerion_package_installer()
