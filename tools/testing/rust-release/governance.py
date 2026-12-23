"""Read-only Governance history and artifact checks with isolated Nx materialization."""
import hashlib
import json
import os
import sys
import tarfile
import tempfile
import tomllib
from pathlib import Path
from unittest import TestCase

HERE = Path(__file__).resolve().parent
# Isolated Python omits the script directory as well as user packages.
sys.path.insert(0, str(HERE))
from proof import PLUGINS, checkout, isolated, run, snapshot, scratch_files

SOURCE = Path(
    os.environ.get("NX_RUST_COMMUNITY_REPO", PLUGINS.parent / "anarchitecture-community")
).resolve()
HOST = Path(os.environ.get("NX_2411_ROOT", PLUGINS.parent / "anarchitecture-modeling")).resolve()
BASE = "9285dc5d9a8e96aa9554b7a58e82225b6163e37b"
RELEASE = "e7c81fe195cdbbb227379e06fc5581461c3083d0"
PREP = "38ff78504c96c4f3eb377e4929ba48ae80c28ada"
ROLLBACK = "e73a7b4cbb0dadc1df99de1178656fde2539784a"
CORE = "governance-core"
RUST = CORE + "-rust"
ROOT = "packages/governance/core"
MOVED = "packages/core"
EVIDENCE = SOURCE / ".release/governance-809"
CHECK = TestCase()

# Public observations from Community #809. The original action receipts were
# incomplete. These are the later reconciled registry bytes, never upload inputs.
CRATE_SHA = "1faefd60e4a4345c0f12bbfc79e795f36dff535b35130c827b01276ccb9b213c"
NPM_SHA = "336c145c007f7b6f1dd274f3f749ee6a750c94818d686a789dadc8d551a8dd0d"
OLD_SHA = "d450874a5181a4c039d734ab23605b801c471727a9c72de92930888720786b6b"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def history(repo, env, revision="HEAD"):
    tags = run(
        repo,
        env,
        "git",
        "tag",
        "--merged",
        revision,
        "--list",
        CORE + "@*",
        RUST + "@*",
        "--format=%(refname:short) %(objectname) %(*objectname)",
    )
    # Pin all 16 npm tags and the Cargo tag, including annotated tag objects.
    digest = sha(("\n".join(sorted(tags.splitlines())) + "\n").encode())
    if digest != "6ded7aac9daced0acc40e8eb279508f0b798ed62bab995013c266358a5ad109f":
        raise ValueError("Missing or divergent reachable release history")
    for tag, commit in (
        (CORE + "@0.4.4", ROLLBACK),
        (CORE + "@0.4.5", RELEASE),
        (RUST + "@0.0.1", RELEASE),
    ):
        assert run(repo, env, "git", "rev-parse", tag + "^{commit}") == commit
        if tag.startswith(RUST):
            manifest = tomllib.loads(
                run(repo, env, "git", "show", tag + ":" + ROOT + "/rust/Cargo.toml")
            )["package"]
            assert manifest["name"] == "anarchitects-governance-core"
        else:
            manifest = json.loads(run(repo, env, "git", "show", tag + ":" + ROOT + "/package.json"))
            assert manifest["name"] == "@anarchitects/governance-core"
        assert manifest["version"] == tag.split("@")[1]


def reconcile(publishers, observed):
    # Reconciliation has no "upload" outcome. A partial read is inconclusive.
    if publishers != ["Community"]:
        raise ValueError("Expected one canonical publisher")
    expected = {
        "crates.io": (CRATE_SHA, RELEASE),
        "next": (NPM_SHA, RELEASE),
        "latest": (OLD_SHA, ROLLBACK),
    }
    if observed.keys() - expected.keys() or any(expected[k] != v for k, v in observed.items()):
        raise ValueError("Registry identity or provenance conflict")
    return "read again" if observed.keys() != expected.keys() else "already present"


def check_files(path, artifact):
    assert sha(path.read_bytes()) == artifact["sha256"]
    members = {}
    with tarfile.open(path) as archive:
        for entry in archive:
            prefix, relative = entry.name.split("/", 1)
            assert prefix == (
                "package" if path.suffix == ".tgz" else "anarchitects-governance-core-0.0.1"
            )
            assert entry.isfile() and relative not in members
            members[relative] = sha(archive.extractfile(entry).read())
    if members != artifact["files"]:
        raise ValueError("Incomplete or changed archive inventory")
    return members


def evidence(env):
    history(SOURCE, env)
    # A Git repository without the source tags must never trigger firstRelease.
    with CHECK.assertRaisesRegex(ValueError, "reachable"):
        history(SOURCE, env, PREP)
    if destination := os.environ.get("GOVERNANCE_DESTINATION"):
        # Optional negative probe only. Reachable history would require new evidence.
        with CHECK.assertRaisesRegex(ValueError, "reachable"):
            history(Path(destination).resolve(), env)
        print("Destination lacks the approved reachable history. Preview refused.", flush=True)
    assert run(SOURCE, env, "git", "rev-parse", "HEAD:" + ROOT) == run(
        SOURCE, env, "git", "rev-parse", RELEASE + ":" + ROOT
    )
    receipt = read(EVIDENCE / "receipt.json")
    assert receipt["source"] == PREP and receipt["tree"] == run(
        SOURCE, env, "git", "rev-parse", PREP + "^{tree}"
    )
    for path, key in (
        ("versions.json", "versionPreviewSha256"),
        ("cargo-staging.patch", "cargoStagingPatchSha256"),
    ):
        assert sha((EVIDENCE / path).read_bytes()) == receipt[key]
    assert (
        sha((EVIDENCE / "npm-qualification.log").read_bytes())
        == receipt["compatibility"]["qualificationLogSha256"]
    )
    crate, npm = receipt["artifacts"]
    rust_files = check_files(EVIDENCE / crate["filename"], crate)
    assert (
        len(rust_files) == 17
        and {".cargo_vcs_info.json", "LICENSE", "NOTICE", "Cargo.lock"} <= rust_files.keys()
    )
    tarball = EVIDENCE / npm["filename"]
    files = check_files(tarball, npm)
    assert len(files) == 93 and {k for k in files if k.endswith(".node")} == {
        "bindings/napi/dist/native/governance-core.node"
    }
    assert {
        "dist/index.js",
        "dist/index.d.ts",
        "host/portable-entry.mjs",
        "host/assessment.mjs",
        "LICENSE",
        "NOTICE",
    } <= files.keys()
    with CHECK.assertRaisesRegex(ValueError, "Incomplete"):
        check_files(
            tarball, {**npm, "files": {k: v for k, v in files.items() if not k.endswith(".node")}}
        )
    rollback = sha((EVIDENCE / "inputs/published-0.4.4.tgz").read_bytes())
    # PREP is the staged crate's VCS input. RELEASE is the approved publication commit.
    with tarfile.open(EVIDENCE / crate["filename"]) as archive:
        vcs = json.load(
            archive.extractfile("anarchitects-governance-core-0.0.1/.cargo_vcs_info.json")
        )
        assert vcs["git"] == {"sha1": PREP, "dirty": True}
    with tarfile.open(tarball) as archive:
        manifest = json.load(archive.extractfile("package/package.json"))
        assert (
            manifest["name"] == "@anarchitects/governance-core" and manifest["version"] == "0.4.5"
        )
        assert manifest["exports"]["."] == {
            "types": "./dist/index.d.ts",
            "node-addons": "./host/portable-entry.mjs",
            "default": "./dist/index.js",
        }
    observations = {"latest": (rollback, ROLLBACK)}
    for channel, artifact in (("crates.io", crate), ("next", npm)):
        assert reconcile(["Community"], observations) == "read again"
        observations[channel] = (artifact["sha256"], RELEASE)
    assert reconcile(["Community"], observations) == "already present"
    with CHECK.assertRaisesRegex(ValueError, "one canonical"):
        reconcile(["Community", "destination"], observations)
    for conflict in ((rollback, RELEASE), (NPM_SHA, None)):
        with CHECK.assertRaisesRegex(ValueError, "conflict"):
            reconcile(["Community"], {**observations, "next": conflict})
    print("Release history, archive membership, channels and recovery checked", flush=True)


def read(path):
    return json.loads(path.read_bytes())


def configure(work, host, layout, expected):
    # Model npm packages only. Keep the owner’s Python and dbt release hooks out.
    moved = layout == "relocated"
    root = MOVED if moved else ROOT
    projects = list(expected) if layout == "source" else [CORE]
    roots = [
        root if p == CORE else "packages/governance/" + p.removeprefix("governance-")
        for p in projects
    ]
    if moved:
        (work / ROOT).rename(work / MOVED)
        cargo = work / "Cargo.toml"
        cargo.write_text(cargo.read_text().replace(ROOT, MOVED))
    settings = read(work / "nx.json")
    config = settings["release"]
    assert set(projects) <= set(config["projects"])
    config["projects"] = projects
    assert (
        config["version"].pop("preVersionCommand")
        == "UV_CACHE_DIR=.cache/uv yarn nx run-many -t build"
    )
    assert config["changelog"]["projectChangelogs"] == {"file": False, "createRelease": "github"}
    config["changelog"]["projectChangelogs"] = {
        "createRelease": False,
        "file": "{projectRoot}/CHANGELOG.md",
        "renderOptions": {
            "versionTitleDate": False,
            "applyUsernameToAuthors": False,
            "commitReferences": False,
        },
    }
    (work / "nx.json").write_text(json.dumps({"release": config, "plugins": []}))
    package = read(work / "package.json")
    package["workspaces"] = roots
    package.pop("nx", None)
    (work / "package.json").write_text(json.dumps(package))
    # Limit discovery to the original manifests and explicit Cargo projects.
    ignored = [
        "apps",
        "tools",
        "packages/editorjs",
        "packages/nest",
        "packages/governance/host-dbt",
        "packages/governance/dbt-package",
    ]
    if moved:
        ignored.append("packages/governance")
    (work / ".nxignore").write_text("\n".join(ignored) + "\n")
    modules = work / "node_modules"
    modules.mkdir()
    for package in (host / "node_modules").iterdir():
        if not package.name.startswith(".") and package.name != "@anarchitects":
            (modules / package.name).symlink_to(package, target_is_directory=True)
    return root


def cargo_check(work, env):
    lock = work / "Cargo.lock"
    assert lock.is_file(), "Missing Cargo.lock"
    data = json.loads(run(work, env, "cargo", "metadata", "--frozen", "--format-version", "1"))
    packages = {p["name"]: p for p in data["packages"] if p["id"] in data["workspace_members"]}
    semantic = packages["anarchitects-governance-core"]
    bridge = packages["anarchitects-governance-core-napi"]
    assert len(packages) == 2 and data["workspace_default_members"] == [semantic["id"]]
    assert semantic["version"] == "0.0.1"
    assert bridge["version"] == "0.0.0" and bridge["publish"] == []
    assert any(
        dep["name"] == semantic["name"]
        and dep.get("path") == str(Path(semantic["manifest_path"]).parent)
        for dep in bridge["dependencies"]
    )


def preview(folder, env, host, revision, lane, layout, expected):
    work = checkout(folder, env, revision, SOURCE)
    env = dict(
        env, GOVERNANCE_SCRATCH=str(work), NX_WORKSPACE_ROOT_PATH=str(work), GIT_ALLOW_PROTOCOL=""
    )
    root = configure(work, host, layout, expected)
    moved = layout == "relocated"
    prepare = revision == PREP
    if lane == "cargo":
        cargo_check(work, env)
        if moved:
            lock = work / "Cargo.lock"
            original = lock.read_bytes()
            try:
                lock.unlink()
                with CHECK.assertRaisesRegex(AssertionError, "Missing Cargo.lock"):
                    cargo_check(work, env)
                stale = original.replace(
                    b'name = "anarchitects-governance-core"\nversion = "0.0.1"',
                    b'name = "anarchitects-governance-core"\nversion = "0.0.0"',
                )
                assert stale != original
                lock.write_bytes(stale)
                with CHECK.assertRaisesRegex(RuntimeError, "Cargo.lock"):
                    cargo_check(work, env)
            finally:
                lock.write_bytes(original)
    before = snapshot(work, env)
    files = scratch_files(work, env)
    output = folder / "preview.json"
    operation = ("compare" if moved else "prepare") if prepare else "noop"
    run(work, env, "node", HERE / "governance-preview.mjs", output, lane, root, operation)
    result = read(output)
    versions = result["versions"]
    print(revision[:7], layout, lane, {p: v["newVersion"] for p, v in versions.items()}, flush=True)
    assert before[:2] == snapshot(work, env)[:2]
    assert not run(work, env, "git", "diff", "--cached", "--name-only")
    if prepare:
        scope = (
            expected if layout == "source" else {CORE: {**expected[CORE], "dependentProjects": []}}
        )
        assert set(versions) == set(scope)
        for project, ref in scope.items():
            assert versions[project] == ref, (project, versions[project], ref)
        assert set(result["notes"]) == set(scope)
        notes = result["notes"][CORE].strip() + "\n"
        # Published 0.4.5 GitHub Release body, without the render date and controller footer.
        original = "e0e28163b77b1a777a23f95bb7c3e0dd0e25356044a43e5044e5e417c20b8e60"
        if moved:
            assert scratch_files(work, env) == files
            assert "there were no code changes" in notes
            assert sha(notes.encode()) != original
            print("Rejected relocated history: historical Core changes missing from Nx notes")
            return
        assert sha(notes.encode()) == original, notes
        paths = [p + "/package.json" for p in read(work / "package.json")["workspaces"]]
        for path in paths:
            assert read(work / path) == json.loads(
                run(work, env, "git", "show", RELEASE + ":" + path)
            ), path
        untracked = scratch_files(work, env)[1]
        changed = run(work, env, "git", "diff", "--name-only", "HEAD").splitlines()
        assert set(changed) == set(paths + ["nx.json", "package.json"]), changed
        for path in paths:
            project = read(work / path)["nx"]["name"]
            notes = result["notes"][project].strip()
            assert notes in untracked.pop(str(Path(path).with_name("CHANGELOG.md"))).decode()
        assert untracked == files[1]
    else:
        assert files == scratch_files(work, env)
        project, version = (RUST, "0.0.1") if lane == "cargo" else (CORE, "0.4.5")
        assert versions[project]["currentVersion"] == version
        if layout != "source" or lane == "cargo":
            assert list(versions) == [project]
            assert not versions[project]["dependentProjects"]
        else:
            assert set(versions) == set(expected)
            edges = versions[project]["dependentProjects"]
            assert {edge["source"] for edge in edges} == set(expected) - {CORE}
            assert all(edge["rawVersionSpec"] == "^0.4.5" for edge in edges)
        assert not result["notes"]
        return version, versions[project]["newVersion"], result["notes"]
    return result


def main():
    with isolated(SOURCE, BASE) as env:
        evidence(env)
        expected = read(EVIDENCE / "versions.json")["npm"]["projectsVersionData"]
        host_change = expected.pop("governance-host-dbt")
        assert (host_change["currentVersion"], host_change["newVersion"]) == ("0.0.10", "0.0.11")
        # Python host propagation remains recorded by Community, beyond the JS comparison.
        runtime = expected["governance-runtime-dbt"]
        (host_edge,) = runtime["dependentProjects"]
        assert host_edge["source"] == "governance-host-dbt"
        runtime["dependentProjects"] = []
        for host, version in ((PLUGINS, "24.1.0"), (HOST, "24.1.1")):
            for package in ("nx", "@nx/js", "@nx/devkit"):
                assert read(host / "node_modules" / package / "package.json")["version"] == version
            print("Nx", version, flush=True)

            def case(revision, lane, layout="source"):
                with tempfile.TemporaryDirectory() as folder:
                    return preview(
                        Path(folder).resolve(), env, host, revision, lane, layout, expected
                    )

            case(PREP, "npm")
            case(PREP, "npm", "core-only")
            case(PREP, "npm", "relocated")
            for lane in ("npm", "cargo"):
                original = case(BASE, lane)
                assert original == case(BASE, lane, "core-only")
                assert original == case(BASE, lane, "relocated")


if __name__ == "__main__":
    main()
