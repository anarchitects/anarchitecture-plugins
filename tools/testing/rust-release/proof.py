"""Offline Modeling release replay. No synthetic history or registry client."""
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib
from contextlib import contextmanager
from pathlib import Path
from unittest import TestCase

HERE = Path(__file__).resolve().parent
PLUGINS = HERE.parents[2]
MODEL = Path(os.environ.get("MODELING_ROOT", PLUGINS.parent / "anarchitecture-modeling")).resolve()
EVIDENCE = Path(os.environ.get("MODELING_183", MODEL / "tmp/183")).resolve()

BEFORE = "031095013f49429ec883c0649de2c382ce01523d"
AFTER = "cd50e6b264bbc345b3f6454c80cd6e7f8090f301"
PRIOR = "65e549ab1fb7b09be8fccec04bbf03cbdc1b535c"
META_FEATURE = "c3dc079f68c4951d73e9cf58267f70df32d7a118"
CHANGE = "48507ea17b192eed2b87a0d9bd95388197364022"
CARGO_PREP = "e6c59d42026dd4b2489b69e1b54e42d253af4e10"
NPM_PREP = "fd3add9ec7af7e4a0bc22bb04e260ee6c185f15c"
CURRENT = "95d83d26d8b492f246beb1044d8bd7c1cbc6e07a"
NPM = ("modeling-core", "modeling-metamodel")
CRATES = tuple(p + "-rust" for p in NPM)
LOCKS = ("Cargo.lock", "tools/conformance/rust/Cargo.lock")
META = "packages/modeling-metamodel/rust"
MOVED = "packages/modeling-metamodel/semantic"


def run(cwd, env, *args):
    result = subprocess.run(args, cwd=cwd, env=env, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed\n{result.stdout[-1800:]}\n{result.stderr[-1800:]}")
    return result.stdout.strip()


def snapshot(root, env):
    return tuple(
        run(root, env, "git", *args)
        for args in (
            ("rev-parse", "HEAD"),
            ("show-ref",),
            ("status", "--porcelain", "-uall"),
        )
    )


@contextmanager
def pinned_source(env, repo, revision):
    source = snapshot(repo, env)
    assert source[0] == revision and not source[2], f"Use the pinned clean checkout at {revision}"
    assert run(repo, env, "git", "rev-parse", "--is-shallow-repository") == "false"
    try:
        yield
    finally:
        assert snapshot(repo, env) == source


def scratch_files(work, env):
    # Status alone cannot detect another edit to an already moved file.
    changed = run(work, env, "git", "diff", "--binary", "HEAD")
    untracked = run(work, env, "git", "ls-files", "--others", "--exclude-standard")
    return changed, {p: (work / p).read_bytes() for p in untracked.splitlines()}


def checkout(temp, env, revision, repo=MODEL):
    work = temp / "tree"
    run(
        temp,
        env,
        "git",
        "clone",
        "--quiet",
        "--no-checkout",
        "--no-hardlinks",
        "--",
        str(repo),
        str(work),
    )
    run(work, env, "git", "remote", "remove", "origin")
    run(work, env, "git", "checkout", "--quiet", "--detach", revision)
    assert run(work, env, "git", "rev-parse", "HEAD") == revision
    return work


def inventory(path):
    with tarfile.open(path) as archive:
        files = {}
        for item in archive:
            assert item.isfile() or item.isdir(), item.name
            assert item.name not in files
            files[item.name] = (item.type, item.mode)
        return files


def archives(temp, env):
    # Existing owner tools verify #174/#183 membership and replay lost acknowledgements
    # in memory. Give the comparator a disposable copy for its output receipt.
    work = checkout(temp, env, CURRENT)
    out = temp / "183"
    for folder in ("producer", "cargo"):
        shutil.copytree(EVIDENCE / folder, out / folder)
    for name in ("candidate", "darwin-arm64", "ledger", "native", "rollback"):
        shutil.copyfile(EVIDENCE / (name + ".json"), out / (name + ".json"))
    tools = work / "tools"
    baseline = EVIDENCE / "baseline"
    for package in NPM:
        npm_file = Path("npm-binding-candidates", package, f"anarchitects-{package}-0.0.4.tgz")
        crate = Path("registry", package + "-0.0.0.crate")
        assert inventory(baseline / npm_file) == inventory(out / "producer" / npm_file)
        assert inventory(EVIDENCE / "base-cargo" / crate) == inventory(out / "cargo" / crate)
    print(
        run(
            work,
            env,
            sys.executable,
            "-IB",
            tools / "proofs/compare-post-move-candidates.py",
            out,
            baseline / "npm-binding-candidates",
            EVIDENCE / "base-cargo/registry",
            baseline / "npm-binding-receipt-linux-x64-gnu/linux-x64-gnu.json",
        )
    )
    ledger = work / "docs/proofs/post-move-candidate-ledger.json"
    assert json.loads(ledger.read_bytes()) == json.loads((out / "verification.json").read_bytes())
    recovery = json.loads(
        run(
            work,
            env,
            sys.executable,
            "-IB",
            tools / "release/rehearse-binding-recovery.py",
            "--post-move",
            out / "producer/npm-binding-candidates",
            out / "cargo/registry",
        )
    )
    assert recovery["completeRetryWrites"] == 0
    assert len(recovery["verifiedArchives"]) == 4
    print("Recovery after", recovery["partialRecoveryAfter"], "complete retry wrote nothing")


def check_cargo(work, env, *, update=False):
    for lock in LOCKS:
        assert (work / lock).is_file(), lock
        manifest = Path(lock).with_name("Cargo.toml")
        args = (
            "cargo",
            "metadata",
            "--offline",
            "--format-version",
            "1",
            "--manifest-path",
            manifest,
        )
        if update:
            run(work, env, *args)
        run(work, env, *args, "--locked")


def check_history(work, env):
    # Both names actually shipped as 0.0.1 under the same Nx project.
    for package in NPM:
        for prefix in ("", "anarchitects-"):
            tag = f"{prefix}{package}-rust@0.0.1"
            path = f"packages/{package}/rust"
            manifest = run(work, env, "git", "show", f"{tag}:{path}/Cargo.toml")
            identity = tomllib.loads(manifest)["package"]
            assert (identity["name"], identity["version"]) == (prefix + package, "0.0.1")
            log = "CHANGELOG.anarchitects.md" if prefix else "CHANGELOG.md"
            assert "0.0.1" in run(work, env, "git", "show", f"{tag}:{path}/{log}")


def check_inheritance(work, env, revision):
    root = "crates/modeling-metamodel" if revision == BEFORE else META
    manifest = tomllib.loads((work / root / "Cargo.toml").read_text())
    assert manifest["package"]["version"] == {"workspace": True}
    if revision == AFTER:
        assert manifest["dependencies"]["modeling-core"] == {"workspace": True}
    metadata = json.loads(
        run(work, env, "cargo", "metadata", "--frozen", "--no-deps", "--format-version", "1")
    )
    crates = {p["name"]: p for p in metadata["packages"]}
    assert crates[NPM[1]]["version"] == crates[NPM[0]]["version"] == "0.0.0"
    (edge,) = crates[NPM[1]]["dependencies"]
    assert Path(edge["path"]) == Path(crates[NPM[0]]["manifest_path"]).parent


def public_edge(manifest, version):
    # Modeling's local VersionActions handles one precise public edge. Never
    # silently drop another table or coerce a different range to an exact pin.
    if set(manifest) != {"package", "dependencies"} or manifest["dependencies"] != {
        "anarchitects-modeling-core": {"path": "../../modeling-core/rust", "version": "=" + version}
    }:
        raise ValueError("unsupported public Cargo dependency shape")


def dependency_cases(work, env):
    def read(path):
        return tomllib.loads((work / path).read_text())

    workspace = read("Cargo.toml")["workspace"]
    private = read("packages/modeling-metamodel/bindings/napi/Cargo.toml")
    assert private["package"]["version"] == {"workspace": True}
    assert private["dependencies"]["modeling-core"] == {"workspace": True}
    assert workspace["dependencies"]["modeling-core"]["package"] == "anarchitects-modeling-core"
    assert (
        read("tools/conformance/rust/Cargo.toml")["dependencies"]["modeling-core"]["package"]
        == "anarchitects-modeling-core"
    )
    manifest = read(META + "/Cargo.toml")
    public_edge(manifest, "0.0.1")
    for table in ("dev-dependencies", "build-dependencies", "target"):
        extra = manifest["dependencies"]
        if table == "target":
            extra = {"cfg(unix)": {"dependencies": extra}}
        with TestCase().assertRaises(ValueError):
            public_edge({**manifest, table: extra}, "0.0.1")
    for spec in ("^0.0.1", "~0.0.1", ">=0.0.1, <0.1.0"):
        altered = tomllib.loads((work / META / "Cargo.toml").read_text().replace("=0.0.1", spec))
        with TestCase().assertRaises(ValueError):
            public_edge(altered, "0.0.1")
    check_history(work, env)


def verify_delta(work, env, lane):
    cargo = lane == "cargo"
    target = CARGO_PREP if cargo else NPM_PREP
    names = (
        ("Cargo.toml", "CHANGELOG.anarchitects.md") if cargo else ("package.json", "CHANGELOG.md")
    )
    expected = set(LOCKS if cargo else ())
    for project in NPM:
        root = Path("packages", project)
        expected.update(str((root / "rust" if cargo else root) / f) for f in names)
    actual = run(work, env, "git", "diff", "--name-only", "HEAD").splitlines()
    assert set(actual) == expected, actual
    assert not run(work, env, "git", "ls-files", "--others", "--exclude-standard")
    for path in expected:
        data = (work / path).read_bytes()
        historical = subprocess.check_output(["git", "show", f"{target}:{path}"], cwd=work, env=env)
        if path.endswith("/CHANGELOG.md"):
            # Only the new npm entry's render date is wall-clock dependent.
            data = re.sub(rb"^## 0\.1\.1 \(\d{4}-\d{2}-\d{2}\)", b"## 0.1.1 (2026-12-19)", data)
        assert data == historical, path


def negative_cases(work, env):
    # Restore each scratch input even when a refusal unexpectedly fails.
    for path in LOCKS:
        lock = work / path
        data = lock.read_bytes()
        try:
            lock.unlink()
            with TestCase().assertRaisesRegex(AssertionError, path):
                check_cargo(work, env)
            lock.write_bytes(b"version = [")
            with TestCase().assertRaisesRegex(RuntimeError, "Cargo.lock"):
                check_cargo(work, env)
            lock.write_bytes(
                subprocess.check_output(["git", "show", "HEAD:" + path], cwd=work, env=env)
            )
            with TestCase().assertRaisesRegex(RuntimeError, "Cargo.lock"):
                check_cargo(work, env)
        finally:
            lock.write_bytes(data)
    for path in (*LOCKS, META + "/Cargo.toml"):
        file = work / path
        data = file.read_bytes()
        try:
            file.write_bytes(data + b"# unrelated edit\n")
            with TestCase().assertRaisesRegex(AssertionError, path):
                verify_delta(work, env, "cargo")
        finally:
            file.write_bytes(data)


def affected(work, env, path):
    modules = work / "node_modules"
    cli = json.loads((modules / "nx/package.json").read_bytes())["bin"]["nx"]
    graph = work.parent / "tasks.json"
    assert (work / path).is_file()
    run(
        work,
        env,
        "node",
        modules / "nx" / cli,
        "affected",
        "-t",
        "binding-candidate",
        "--files",
        path,
        "--graph=" + str(graph),
    )
    plan = json.loads(graph.read_bytes())
    graph.unlink()
    return plan


def check_binding_tasks(work, env):
    owner = "modeling-metamodel"
    for folder in ("napi", "wasm"):
        path = f"packages/{owner}/bindings/{folder}/src/lib.rs"
        manifest = tomllib.loads((work / Path(path).parents[1] / "Cargo.toml").read_text())
        assert manifest["package"]["publish"] is False
        assert manifest["dependencies"][owner] == {"workspace": True}
        plan = affected(work, env, path)
        writers = {}
        for name, project in plan["graph"]["nodes"].items():
            for target, config in project["data"]["targets"].items():
                for path in config.get("outputs", []):
                    writers.setdefault(path, []).append(name + ":" + target)
        for project in NPM:
            for directory, suffix in (
                ("binding-candidates", ":binding-candidate"),
                ("node-bindings", "-node:node-build"),
                ("wasm-bindings", "-wasm:wasm-build"),
            ):
                assert writers["{workspaceRoot}/dist/" + directory + "/" + project] == [
                    project + suffix
                ]
        tasks = plan["tasks"]["dependencies"]
        selected = [task for task in tasks if task.endswith(":binding-candidate")]
        print(folder, "affected candidates", selected, flush=True)
        assert selected == [owner + ":binding-candidate"]
        for task, dependency in (
            (":binding-candidate", ":build"),
            (":binding-candidate", ":wasm-build"),
            (":build", "-node:node-build"),
            (":wasm-build", "-wasm:wasm-build"),
        ):
            assert owner + dependency in {d["id"] for d in tasks[owner + task]}


def replay(temp, env, host, revision, lane, *, move=False):
    work = checkout(temp, env, revision)
    env = dict(
        env,
        NX_WORKSPACE_ROOT_PATH=str(work),
        MODELING_RELEASE_SCRATCH=str(work),
        GIT_ALLOW_PROTOCOL="",
    )
    if lane == "npm":
        # Render the same PR links as the npm owner. Git transport stays disabled.
        run(
            work,
            env,
            "git",
            "config",
            "remote.origin.url",
            "https://github.com/anarchitects/anarchitecture-modeling.git",
        )
    # Keep Vite's transient config bundles and Nx caches in the disposable tree.
    modules = work / "node_modules"
    modules.mkdir()
    for package in (host / "node_modules").iterdir():
        if not package.name.startswith(".") and package.name != "@anarchitects":
            (modules / package.name).symlink_to(package, target_is_directory=True)
    if move:
        (work / META).rename(work / MOVED)
        for lock in LOCKS:
            manifest = (work / lock).with_name("Cargo.toml")
            assert META in manifest.read_text()
            manifest.write_text(manifest.read_text().replace(META, MOVED))
    if lane == "cargo":
        check_cargo(work, env)
        if revision == CHANGE:
            dependency_cases(work, env)
    if revision in (BEFORE, AFTER):
        check_inheritance(work, env, revision)
    if revision == CURRENT and lane == "npm" and not move:
        check_binding_tasks(work, env)
    if revision == META_FEATURE and lane == "npm":
        # #254 also touched an input shared by both npm assembly targets.
        tasks = affected(work, env, "docs/consumer/api.md")["tasks"]["dependencies"]
        assert all(p + ":binding-candidate" in tasks for p in NPM)
    before = snapshot(work, env)
    files = scratch_files(work, env)
    output = temp / "result.json"
    apply = revision in (CHANGE, CARGO_PREP)
    run(
        work, env, "node", HERE / "preview.mjs", output, lane, "materialize" if apply else "preview"
    )
    result = json.loads(output.read_bytes())
    if lane == "cargo":
        assert result["units"][1]["root"] == (MOVED if move else META)
    if apply:
        if lane == "cargo":
            check_cargo(work, env, update=True)
        verify_delta(work, env, lane)
        if lane == "cargo":
            negative_cases(work, env)
    after = snapshot(work, env)
    assert before[:2] == after[:2] and not run(work, env, "git", "diff", "--cached", "--name-only")
    if not apply:
        assert before == after and files == scratch_files(work, env)
    versions = result["versions"]
    owners = CRATES if lane == "cargo" else NPM
    assert set(versions) == set(owners)
    (edge,) = versions[owners[0]]["dependentProjects"]
    assert (edge["source"], edge["target"]) == (owners[1], owners[0])
    old = versions[owners[0]]["currentVersion"]
    assert versions[owners[1]]["currentVersion"] == old
    new = versions[owners[1]]["newVersion"]
    updates = {p: v["newVersion"] for p, v in versions.items() if v["newVersion"]}
    selected = owners[1:] if revision == META_FEATURE and lane == "cargo" else owners
    assert updates == ({p: new for p in selected} if new else {}), updates
    assert edge["rawVersionSpec"] == ("=" + old if lane == "cargo" else "workspace:*")
    assert set(result["notes"]) == set(updates)
    print(revision[:7], lane, "moved" if move else "", old, "→", updates or "unchanged", flush=True)
    return old, new


@contextmanager
def isolated(repo, revision):
    if not __debug__:
        raise RuntimeError("Proof requires Python assertions")
    with tempfile.TemporaryDirectory() as home:
        env = dict(
            PATH=os.environ["PATH"],
            HOME=home,
            GIT_CONFIG_NOSYSTEM="1",
            GIT_TERMINAL_PROMPT="0",
            GIT_OPTIONAL_LOCKS="0",
            NX_DAEMON="false",
            NX_NO_CLOUD="true",
            NX_ISOLATE_PLUGINS="false",
            NX_INTERACTIVE="false",
            CARGO_NET_OFFLINE="true",
            YARN_ENABLE_NETWORK="0",
            npm_config_offline="true",
        )
        with pinned_source(env, repo, revision):
            # Copy the offline registry, never Cargo credentials.
            registry = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")) / "registry"
            for name in ("index", "cache"):
                shutil.copytree(registry / name, Path(home) / ".cargo/registry" / name)
            yield env


def run_matrix(env):
    with tempfile.TemporaryDirectory() as folder:
        archives(Path(folder).resolve(), env)
    for host, version in ((PLUGINS, "24.1.0"), (MODEL, "24.1.1")):
        for package in ("nx", "@nx/js", "@nx/devkit"):
            assert (
                json.loads((host / "node_modules" / package / "package.json").read_bytes())[
                    "version"
                ]
                == version
            )
        print("Nx", version)

        def case(revision, lane, move=False):
            with tempfile.TemporaryDirectory() as folder:
                return replay(Path(folder).resolve(), env, host, revision, lane, move=move)

        assert case(BEFORE, "npm") == case(AFTER, "npm") == ("0.0.4", "0.0.5")
        assert case(PRIOR, "npm") == ("0.1.0", None)
        assert case(META_FEATURE, "cargo") == ("0.0.1", "0.0.2")
        assert case(META_FEATURE, "npm") == ("0.1.0", "0.1.1")
        assert case(CHANGE, "cargo") == ("0.0.1", "0.0.2")
        assert case(CARGO_PREP, "npm") == ("0.1.0", "0.1.1")
        for lane, current in (("cargo", "0.0.2"), ("npm", "0.1.1")):
            assert case(CURRENT, lane) == case(CURRENT, lane, True) == (current, None)


if __name__ == "__main__":
    with isolated(MODEL, CURRENT) as env:
        run_matrix(env)
