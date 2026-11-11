#!/usr/bin/env bash
# After the data disk was made bigger in Azure (data_disk_gb in terraform.tfvars + `terraform apply`), run this
# ON THE SERVER so the system uses the new space. Nothing is erased; the app keeps running.
#   sudo bash grow-disk.sh
set -euo pipefail
DATA_DIR="${DATA_DIR:-/data}"
dev="$(findmnt -n -o SOURCE "$DATA_DIR")"
[[ -n "$dev" ]] || { echo "$DATA_DIR is not mounted" >&2; exit 1; }
echo "Before: $(df -h "$DATA_DIR" | tail -1)"
# The disk has no partition table (the file system covers the whole disk), so growing the file system is enough.
echo 1 > "/sys/class/block/$(basename "$(readlink -f "$dev")")/device/rescan" 2>/dev/null || true
resize2fs "$dev"
echo "After:  $(df -h "$DATA_DIR" | tail -1)"
