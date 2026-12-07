"""Verify the GitHub receipt, OCI manifest -> config relation and loaded layer identities."""
import hashlib
import json
import re
import subprocess
import sys
import tarfile
from pathlib import Path

archive, receipt = map(Path, sys.argv[1:])
config_id, tag, revision = receipt.read_text(encoding="ascii").split()
require_digest = lambda digest: bool(re.fullmatch(r"sha256:[0-9a-f]{64}", digest))
assert require_digest(config_id) and re.fullmatch(r"pingx-resume-candidate:[0-9a-f]{40}", tag)
assert re.fullmatch(r"[0-9a-f]{40}", revision)
meta = {}
with tarfile.open(archive, "r|gz") as img:
    for item in img:
        if item.isfile() and (item.name in ("index.json", "manifest.json") or
            (item.name.startswith("blobs/sha256/") and item.size <= 256*1024)):
            meta[item.name] = img.extractfile(item).read()
def blob(digest):
    assert require_digest(digest)
    raw = meta["blobs/sha256/" + digest.split(":")[1]]
    assert "sha256:" + hashlib.sha256(raw).hexdigest() == digest
    return json.loads(raw)
index = json.loads(meta["index.json"])["manifests"]
assert len(index) == 1
manifest_id = index[0]["digest"]
manifest = blob(manifest_id)
assert manifest["config"]["digest"] == config_id
config = blob(config_id)
assert config["architecture"] == "amd64" and config["os"] == "linux"
assert any(tag in entry["RepoTags"] and entry["Config"].endswith(config_id.split(":")[1])
           for entry in json.loads(meta["manifest.json"]))
fields = "{{.Id}}\n{{.Os}}/{{.Architecture}}\n{{json .RootFS.Layers}}\n{{json .Config.Labels}}"
actual_id, platform, layer_json, label_json = subprocess.check_output(
    ["docker","image","inspect","--format",fields,tag],text=True,timeout=15).strip().splitlines()
# Engines may report the OCI manifest as .Id, rather than its verified config digest.
assert actual_id in {config_id,manifest_id} and platform == "linux/amd64"
assert json.loads(layer_json) == config["rootfs"]["diff_ids"]
labels = json.loads(label_json)
assert labels["org.opencontainers.image.revision"] == revision
assert labels["space.pingxingxian.toolbox.revision"] == tag.split(":")[1]
print("VERIFIED",tag,"manifest="+manifest_id,"config="+config_id,"layers="+str(len(config["rootfs"]["diff_ids"])),flush=True)
