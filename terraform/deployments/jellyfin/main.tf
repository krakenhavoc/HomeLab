resource "proxmox_virtual_environment_file" "jellyfin_host_cloudinit" {
  provider     = pve
  content_type = "snippets"
  datastore_id = "snippets"
  node_name    = var.pve.host

  source_raw {
    data = templatefile("${path.module}/templates/setup-jellyfin.yaml.tftpl", {
      hostname       = "${var.jellyfin_host.name_prefix}-${var.jellyfin_host.env}",
      admin_username = "jellyfin"
      release_tag    = var.jellyfin_release_tag
      nfs_server     = var.nfs_server_ip
      nfs_path       = var.nfs_server_path
    })
    file_name = "setup-jellyfin-${var.jellyfin_host.env}.yaml"
  }
}

# Jellyfin, trialled as a free way to share the Plex library outside the
# house. Reads the same media share as Plex, read-only, so it can't touch
# Plex's files. Config and metadata live on the VM disk.
resource "proxmox_virtual_environment_vm" "jellyfin" {
  provider = pve

  name        = "${var.jellyfin_host.name_prefix}-${var.jellyfin_host.env}"
  node_name   = var.pve.host
  description = var.jellyfin_host.description
  tags        = sort(concat(["terraform"], var.jellyfin_host.tags))
  bios        = var.jellyfin_host.bios

  clone {
    vm_id = data.proxmox_virtual_environment_vms.noble_template.vms[0].vm_id
    full  = true
  }

  agent {
    enabled = true
    trim    = true
  }

  cpu {
    cores = var.jellyfin_host.cpu_cores
    # Software transcoding (no GPU): host passes AVX2 through to ffmpeg.
    type = "host"
  }

  memory {
    dedicated = var.jellyfin_host.memory_mb
  }

  disk {
    datastore_id = var.vm_disk_datastore_id
    interface    = var.jellyfin_host.disk_interface
    iothread     = true
    discard      = "on"
    size         = var.jellyfin_host.os_disk_size
  }

  initialization {
    datastore_id = var.vm_cloudinit_datastore_id
    ip_config {
      ipv4 {
        address = "dhcp"
      }
    }
    user_data_file_id = proxmox_virtual_environment_file.jellyfin_host_cloudinit.id
  }

  network_device {
    bridge      = var.jellyfin_host.network_bridge
    vlan_id     = var.jellyfin_host.vlan_id
    mac_address = var.jellyfin_host.mac_address
  }

  serial_device {}

  vga {
    type = "std"
  }

  operating_system {
    type = "l26"
  }
}

output "jellyfin_vm_id" {
  value = proxmox_virtual_environment_vm.jellyfin.vm_id
}
