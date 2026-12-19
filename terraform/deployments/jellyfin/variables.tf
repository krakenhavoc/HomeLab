variable "pve" {
  description = "Object containing the ProxMox Virtual Environment details"
  type = object({
    endpoint = string
    host     = string
  })
  default = {
    endpoint = "https://pve.labxp.io:8006"
    host     = "pve"
  }
}

variable "vm_disk_datastore_id" {
  description = "Datastore ID for the VM disk"
  type        = string
}

variable "vm_cloudinit_datastore_id" {
  description = "Datastore ID for cloud-init snippets"
  type        = string
}

variable "jellyfin_host" {
  description = "Configuration for the Jellyfin host"
  type = object({
    env            = optional(string, "prd")
    name_prefix    = optional(string, "jellyfin")
    description    = optional(string, "Jellyfin media server (reads the Plex media share read-only)")
    tags           = optional(list(string), ["media"])
    bios           = optional(string, "ovmf")
    cpu_cores      = optional(number, 4)
    memory_mb      = optional(number, 4096)
    os_disk_size   = optional(number, 30)
    disk_interface = optional(string, "virtio0")
    network_bridge = optional(string, "vmbr0")
    vlan_id        = optional(number, 10)

    # A static DHCP lease on the firewall can be keyed on this later.
    mac_address = optional(string, null)
  })
  default = {}
}

variable "jellyfin_release_tag" {
  description = "jellyfin/jellyfin image tag"
  type        = string
  default     = "latest"
}

variable "nfs_server_ip" {
  description = "IP of the NFS server holding the media"
  type        = string
}

variable "nfs_server_path" {
  description = "Media export on the NFS server (mounted read-only)"
  type        = string
}
