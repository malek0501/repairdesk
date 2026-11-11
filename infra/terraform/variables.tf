variable "subscription_id" {
  description = "Azure subscription id (az account show --query id -o tsv)"
  type        = string
}

variable "location" {
  description = "Azure region. Student subscriptions only allow some regions (see the policy check in docs/deploiement-azure.md)."
  type        = string
  default     = "spaincentral"
}

variable "name" {
  description = "Prefix of every resource name"
  type        = string
  default     = "repairdesk"
}

variable "vm_size" {
  description = "B2ats_v2 (2 vCPU, 1 GB) is in the student free services (750 h/month). Grow to Standard_B2als_v2 (4 GB) when shops arrive."
  type        = string
  default     = "Standard_B2ats_v2"
}

variable "os_disk_gb" {
  description = "System disk: Ubuntu + Docker binaries only (the app's data is on the data disk)"
  type        = number
  default     = 30
}

variable "data_disk_gb" {
  description = "Data disk: database, photos, backups. Grow it when it is ~70% full (64 -> 128 -> 256). It can never shrink."
  type        = number
  default     = 64
}

variable "admin_username" {
  type    = string
  default = "azureuser"
}

variable "ssh_public_key_path" {
  description = "Public half of the SSH key used to log in (the private half never leaves your computer)"
  type        = string
}

variable "ssh_allowed_cidr" {
  description = "Only this address may use SSH, e.g. \"196.203.10.20/32\" (your current public IP). Re-apply when it changes."
  type        = string
}

variable "dns_label" {
  description = "Free name: <dns_label>.<region>.cloudapp.azure.com (used until you have your own domain)"
  type        = string
  default     = "repairdesk-pilote"
}

variable "budget_amount" {
  description = "Monthly budget in the subscription currency (USD for Azure for Students). Alerts at 25/50/75/100 %."
  type        = number
  default     = 60
}

variable "budget_emails" {
  description = "Who receives the cost alerts"
  type        = list(string)
}

variable "create_budget" {
  description = "Some offers do not support budgets through the API; set false if the apply fails on the budget only"
  type        = bool
  default     = true
}
