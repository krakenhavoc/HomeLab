vm_disk_datastore_id      = "ssd_1641G_thin"
vm_cloudinit_datastore_id = "ssd_1641G_thin"

# Jellyfin trial: home-only for now (http://<vm>:8096). Same VLAN as Plex and
# the NFS server.
jellyfin_host = {
  env         = "prd"
  name_prefix = "jellyfin"
  tags        = ["media", "prd"]
  cpu_cores   = 4
  memory_mb   = 4096
  # Metadata and image cache grow with the library.
  os_disk_size = 30
  vlan_id      = 10
  mac_address  = "BC:24:11:00:0A:20"
}

nfs_server_ip   = "192.168.10.9"
nfs_server_path = "/export/nfs/media"
